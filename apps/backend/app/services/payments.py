"""Paying for orders with Razorpay.

The browser only opens the payment window. The price comes from the order, and whether the money has arrived
is asked at Razorpay, never believed of a browser. A paid order starts the same as one that an administrator
confirms.
"""

import asyncio
import itertools
import logging
import secrets
import uuid
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import razorpay
from razorpay.errors import BadRequestError, GatewayError, ServerError, SignatureVerificationError
from sqlalchemy import select

from app.core.config import Settings
from app.core.errors import AppError, ConflictError
from app.db.session import SessionFactory
from app.models import PlanOrder, User
from app.models.enums import OrderStatus
from app.schemas.plans import OnlinePayment, PaymentOut, PaymentProblem, PaymentProof, PaymentStatus
from app.services import plans
from app.services.settings import RuntimeSettings

logger = logging.getLogger(__name__)

CURRENCY = "INR"
SMALLEST = 100
"""Paise. Razorpay takes nothing below one rupee."""
TIMEOUT = (5, 15)
"""Seconds to connect, and seconds to wait for the answer."""
WATCH_SECONDS = 60
RECENT = timedelta(hours=1)
WATCHED = timedelta(days=7)
"""A bank can report a payment days later."""


class PaymentUnavailableError(AppError):
    """Razorpay did not do what it was asked. The reason is in the log, not in the answer."""

    status_code = 500
    code = "payment_unavailable"

    def __init__(self) -> None:
        super().__init__("Razorpay does not answer as expected at the moment. Try again in a few minutes.")


class Payments:
    def __init__(self, settings: Settings, sessions: SessionFactory) -> None:
        self._sessions = sessions
        self._key_id = settings.razorpay_key_id
        self._client: Any = None
        if self._key_id:
            keys = (self._key_id, settings.razorpay_key_secret.get_secret_value())
            self._client = razorpay.Client(auth=keys, base_url=settings.razorpay_api_url)

    @property
    def mode(self) -> OnlinePayment:
        if self._client is None:
            return OnlinePayment.OFF
        return OnlinePayment.TEST if self._key_id.startswith("rzp_test_") else OnlinePayment.LIVE

    def offered(self, runtime: RuntimeSettings) -> OnlinePayment:
        """What the website shows: an administrator can switch it off without touching the keys."""
        return self.mode if runtime.online_payment_enabled else OnlinePayment.OFF

    async def status(self) -> PaymentStatus:
        """For administrators: asks Razorpay whether it takes the keys."""
        problem = None
        if self._client is not None:
            try:
                # The list of orders fails at times, though the keys are right and people can pay.
                await self._call(self._client.refund.all, {"count": 1})
            except PaymentUnavailableError as error:
                refused = isinstance(error.__cause__, BadRequestError)
                problem = PaymentProblem.KEYS_REFUSED if refused else PaymentProblem.NOT_REACHED
        return PaymentStatus(mode=self.mode, problem=problem)

    # --- One payment -----------------------------------------------------------------------------

    async def start(self, user: User, order_id: uuid.UUID) -> PaymentOut:
        """What the browser needs to open the payment window. A second try is about the same payment."""
        async with self._sessions() as session:
            if self.offered(await RuntimeSettings.load(session)) is OnlinePayment.OFF:
                raise ConflictError("Paying here is not possible at the moment.", code="no_online_payment")
            order = await plans.own_order(session, user, order_id)
        plans.must_wait(order)
        amount = int(order.price * 100)
        if amount < SMALLEST:
            raise AppError("Less than one rupee cannot be paid here.", code="amount_too_small")
        known = order.razorpay_order_id
        if known and await self._still_counts(known):
            plans.must_wait(await self._look(order))  # paid before, and the browser never said so
        else:
            order.razorpay_order_id = await self._create(order, amount)
        async with self._sessions.begin() as session:
            saved = await plans.own_order(session, user, order_id, lock=True)
            plans.must_wait(saved)
            if saved.razorpay_order_id == known:  # otherwise a second click was faster, and that one counts
                saved.razorpay_order_id = order.razorpay_order_id
            saved.payment_started_at = datetime.now(UTC)
            assert saved.razorpay_order_id  # noqa: S101
            return PaymentOut(
                order_id=saved.razorpay_order_id, amount=amount, currency=CURRENCY, key_id=self._key_id
            )

    async def confirm(self, user: User, order_id: uuid.UUID, proof: PaymentProof) -> PlanOrder:
        """The payment window says it was paid. Its signature can only come from Razorpay."""
        async with self._sessions() as session:
            order = await plans.own_order(session, user, order_id)
        if not (proof.razorpay_order_id and proof.razorpay_payment_id and proof.razorpay_signature):
            raise AppError("The report about the payment is not complete.", code="payment_incomplete")
        if not self._is_signed(order, proof):
            logger.warning("payment_signature_refused", extra={"order_id": str(order.id)})
            raise AppError("This payment could not be confirmed.", code="payment_not_valid")
        return await self._look(order)

    async def check(self, user: User, order_id: uuid.UUID) -> PlanOrder:
        """For somebody who paid and never got back to the website."""
        async with self._sessions() as session:
            order = await plans.own_order(session, user, order_id)
        return await self._look(order)

    def _is_signed(self, order: PlanOrder, proof: PaymentProof) -> bool:
        if self._client is None or proof.razorpay_order_id != order.razorpay_order_id:
            return False
        try:
            self._client.utility.verify_payment_signature(
                {
                    "razorpay_order_id": order.razorpay_order_id,  # ours, not the one the browser sent
                    "razorpay_payment_id": proof.razorpay_payment_id,
                    "razorpay_signature": proof.razorpay_signature,
                }
            )
        except (SignatureVerificationError, TypeError):  # TypeError: it is not even plain text
            return False
        return True

    # --- Payments nobody reported ------------------------------------------------------------------

    async def watch(self) -> None:
        """Whoever closes the browser right after paying gets the plan all the same."""
        if self._client is None:
            return
        for turn in itertools.count():
            try:
                # Those of the last hour every minute, the others every hour and after a start.
                await self.look_at_open(RECENT if turn % 60 else WATCHED)
            except PaymentUnavailableError:
                pass  # The reason is in the log. The next turn tries again.
            except Exception:
                logger.exception("payments_not_checked")
            await asyncio.sleep(WATCH_SECONDS)

    async def look_at_open(self, started_within: timedelta) -> None:
        query = select(PlanOrder).where(
            PlanOrder.razorpay_order_id.is_not(None),
            PlanOrder.razorpay_payment_id.is_(None),
            PlanOrder.payment_started_at > datetime.now(UTC) - started_within,
        )
        async with self._sessions() as session:
            open_orders = (await session.scalars(query)).all()
        for order in open_orders:
            await self._look(order)

    async def _look(self, order: PlanOrder) -> PlanOrder:
        """Ask Razorpay, and start the plan when the money has arrived."""
        if self._client is None or order.razorpay_order_id is None or order.razorpay_payment_id:
            return order
        found = await self._payments(order.razorpay_order_id)
        held = next((one for one in found if one["status"] == "authorized"), None)
        if held and order.status is OrderStatus.PENDING and not any(map(_has_arrived, found)):
            # The account at Razorpay is set to take payments by hand, or is about to take this one itself.
            await self._take(held)
            found = await self._payments(order.razorpay_order_id)
        payment = next(filter(_has_arrived, found), None)
        if payment is None:
            return order
        async with self._sessions() as session:
            return await plans.payment_received(session, order.id, payment["id"])

    # --- Razorpay --------------------------------------------------------------------------------

    async def _still_counts(self, razorpay_order_id: str) -> bool:
        """Not if it was made with other keys, or if its money was given back: it takes no second payment."""
        try:
            remote = await self._call(self._client.order.fetch, razorpay_order_id)
        except PaymentUnavailableError as error:
            if isinstance(error.__cause__, BadRequestError):
                return False
            raise
        return remote["status"] != "paid" or any(map(_has_arrived, await self._payments(razorpay_order_id)))

    async def _create(self, order: PlanOrder, amount: int) -> str:
        receipt = f"{order.id.hex}-{secrets.token_hex(3)}"  # at most 40 characters, and never the same again
        values = {"amount": amount, "currency": CURRENCY, "receipt": receipt}
        return str((await self._call(self._client.order.create, values))["id"])

    async def _payments(self, razorpay_order_id: str) -> list[dict[str, Any]]:
        found: list[dict[str, Any]] = (await self._call(self._client.order.payments, razorpay_order_id))[
            "items"
        ]
        return found

    async def _take(self, payment: dict[str, Any]) -> None:
        # The library writes the amount into what it is given, and shares its own default between calls.
        values = {"currency": payment["currency"]}
        try:
            await self._call(self._client.payment.capture, payment["id"], payment["amount"], values)
        except PaymentUnavailableError as error:
            if not isinstance(error.__cause__, BadRequestError):
                raise  # Refused is fine when Razorpay was faster. The next look tells.

    async def _call(self, call: Callable[..., dict[str, Any]], *args: object) -> dict[str, Any]:
        try:
            return await asyncio.to_thread(call, *args, timeout=TIMEOUT)  # the library blocks while it waits
        except (BadRequestError, GatewayError, ServerError, OSError) as error:
            reason = {"error_type": type(error).__name__, "reason": str(error)[:200]}
            logger.error("razorpay_failed", extra=reason)
            raise PaymentUnavailableError from error


def _has_arrived(payment: dict[str, Any]) -> bool:
    return payment["status"] == "captured" and payment.get("refund_status") != "full"

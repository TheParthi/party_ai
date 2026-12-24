"""Plans for sale, orders, and what administrators give to people."""

import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, InvalidInputError, NotFoundError
from app.models import AllowanceGrant, Plan, PlanOrder, Subscription, UsageRecord, User
from app.models.enums import OrderStatus, Product, UserStatus
from app.schemas.plans import (
    AdminOrder,
    CustomerOut,
    GrantInput,
    GrantOut,
    OrderOut,
    PlanDetail,
    PlanOut,
    SubscriptionOut,
    UserAccess,
)
from app.services import access
from app.services.audit import Actor, AuditAction, record

CUSTOMER_DAYS = 30
_OFFER = ("price", "period_days", "text_limit", "image_limit", "audio_minutes")
_ORDER = (Plan.product, Plan.is_free.desc(), Plan.position, Plan.price, Plan.id)


def _running(now: datetime) -> list[Any]:
    return [Subscription.ends_at > now, Subscription.ended_early_at.is_(None)]


# --- Plans ---------------------------------------------------------------------------------------


async def list_plans(session: AsyncSession) -> list[PlanDetail]:
    count = (
        select(func.count())
        .where(Subscription.plan_id == Plan.id, *_running(datetime.now(UTC)))
        .scalar_subquery()
    )
    rows = (await session.execute(select(Plan, count).order_by(*_ORDER))).all()
    return [
        PlanDetail(**PlanOut.model_validate(plan).model_dump(), active_subscriptions=active)
        for plan, active in rows
    ]


async def public_plans(session: AsyncSession) -> list[Plan]:
    return list((await session.scalars(select(Plan).where(Plan.is_public).order_by(*_ORDER))).all())


async def _plan(session: AsyncSession, plan_id: uuid.UUID, *, lock: bool = False) -> Plan:
    plan = await session.get(Plan, plan_id, with_for_update=lock or None)
    if plan is None:
        raise NotFoundError("This plan does not exist.")
    return plan


def _plain(value: object) -> object:
    return format(value, ".2f") if isinstance(value, Decimal) else value


async def _only_one_recommended(session: AsyncSession, plan: Plan) -> None:
    if plan.is_recommended:
        others = select(Plan).where(Plan.product == plan.product, Plan.id != plan.id, Plan.is_recommended)
        for other in (await session.scalars(others)).all():
            other.is_recommended = False


async def create_plan(session: AsyncSession, actor: Actor, values: dict[str, Any]) -> Plan:
    plan = Plan(**values, is_free=False)
    session.add(plan)
    await session.flush()
    await _only_one_recommended(session, plan)
    details = {key: _plain(value) for key, value in values.items()}
    record(session, actor, AuditAction.PLAN_CREATED, resource=("plan", plan.id), details=details)
    await session.commit()
    await session.refresh(plan)
    return plan


async def update_plan(
    session: AsyncSession, actor: Actor, plan_id: uuid.UUID, values: dict[str, Any]
) -> Plan:
    """What was sold already keeps its limits. Only new orders and the free plan follow the change."""
    plan = await _plan(session, plan_id, lock=True)
    if plan.is_free:
        if values["price"]:
            raise InvalidInputError("The free plan has no price.")
        values["is_recommended"] = False
    elif not values["price"] or values["period_days"] is None:
        raise InvalidInputError("A paid plan needs a price and a number of days.")
    changed = {key: value for key, value in values.items() if getattr(plan, key) != value}
    if changed:
        details: dict[str, object] = {
            key: {"from": _plain(getattr(plan, key)), "to": _plain(value)} for key, value in changed.items()
        }
        for key, value in changed.items():
            setattr(plan, key, value)
        await _only_one_recommended(session, plan)
        details["name"] = details.get("name", plan.name)
        record(session, actor, AuditAction.PLAN_UPDATED, resource=("plan", plan.id), details=details)
        await session.commit()
        await session.refresh(plan)
    return plan


async def delete_plan(session: AsyncSession, actor: Actor, plan_id: uuid.UUID) -> None:
    plan = await _plan(session, plan_id, lock=True)
    if plan.is_free:
        raise ConflictError("The free plan cannot be deleted. Hide it instead.", code="free_plan")
    used = await session.scalar(select(PlanOrder.id).where(PlanOrder.plan_id == plan_id).limit(1))
    used = used or await session.scalar(
        select(Subscription.id).where(Subscription.plan_id == plan_id).limit(1)
    )
    if used:
        raise ConflictError("People have ordered or had this plan. Hide it instead.", code="plan_in_use")
    details = {"name": plan.name, "product": plan.product.value}
    record(session, actor, AuditAction.PLAN_DELETED, resource=("plan", plan.id), details=details)
    await session.delete(plan)
    await session.commit()


# --- Orders --------------------------------------------------------------------------------------


async def place_order(session: AsyncSession, actor: Actor, user: User, plan_id: uuid.UUID) -> PlanOrder:
    plan = await _plan(session, plan_id)
    if plan.is_free or not plan.is_public:
        raise ConflictError("This plan cannot be ordered.", code="not_for_sale")
    await session.get(User, user.id, with_for_update=True)  # two clicks make one order
    waiting = await session.scalar(
        select(PlanOrder)
        .where(
            PlanOrder.user_id == user.id,
            PlanOrder.plan_id == plan_id,
            PlanOrder.status == OrderStatus.PENDING,
        )
        .with_for_update()
    )
    offer = {name: getattr(plan, name) for name in _OFFER}
    if waiting and offer == {name: getattr(waiting, name) for name in _OFFER}:
        return waiting
    if waiting:
        # The plan was changed since. Whoever orders it now has seen the new offer, so that one counts.
        await _settle(session, actor, waiting, OrderStatus.CANCELLED)
        await session.flush()
    order = PlanOrder(user_id=user.id, plan_id=plan.id, product=plan.product, plan_name=plan.name, **offer)
    session.add(order)
    await session.flush()
    details = {"plan": plan.name, "product": plan.product.value, "price": _plain(plan.price)}
    record(session, actor, AuditAction.ORDER_PLACED, resource=("order", order.id), details=details)
    await session.commit()
    await session.refresh(order)
    return order


async def own_orders(session: AsyncSession, user_id: uuid.UUID) -> list[OrderOut]:
    query = (
        select(PlanOrder).where(PlanOrder.user_id == user_id).order_by(PlanOrder.created_at.desc()).limit(20)
    )
    return [OrderOut.model_validate(order) for order in (await session.scalars(query)).all()]


async def own_order(
    session: AsyncSession, user: User, order_id: uuid.UUID, *, lock: bool = False
) -> PlanOrder:
    order = await session.get(PlanOrder, order_id, with_for_update=lock or None)
    if order is None or order.user_id != user.id:
        raise NotFoundError("This order does not exist.")
    return order


def must_wait(order: PlanOrder) -> None:
    if order.status is not OrderStatus.PENDING:
        raise ConflictError("This order is settled already.", code="order_settled")


async def cancel_order(session: AsyncSession, actor: Actor, user: User, order_id: uuid.UUID) -> None:
    order = await own_order(session, user, order_id, lock=True)
    must_wait(order)
    await _settle(session, actor, order, OrderStatus.CANCELLED)
    await session.commit()


async def cancel_waiting_orders(session: AsyncSession, actor: Actor, user: User) -> None:
    """Part of leaving. The caller commits."""
    waiting = select(PlanOrder).where(PlanOrder.user_id == user.id, PlanOrder.status == OrderStatus.PENDING)
    for order in (await session.scalars(waiting.with_for_update())).all():
        await _settle(session, actor, order, OrderStatus.CANCELLED)


async def list_orders(
    session: AsyncSession, status: OrderStatus | None, limit: int, offset: int
) -> tuple[list[AdminOrder], int]:
    where = [PlanOrder.status == status] if status else []
    total = await session.scalar(select(func.count()).select_from(PlanOrder).where(*where)) or 0
    query = (
        select(PlanOrder, User.email, User.full_name)
        .join(User, User.id == PlanOrder.user_id)
        .where(*where)
        .order_by(PlanOrder.created_at.desc(), PlanOrder.id)
        .limit(limit)
        .offset(offset)
    )
    return [
        AdminOrder(
            **OrderOut.model_validate(order).model_dump(),
            user_id=order.user_id,
            user_email=email,
            user_name=name,
        )
        for order, email, name in (await session.execute(query)).all()
    ], total


async def _settle(
    session: AsyncSession, actor: Actor, order: PlanOrder, status: OrderStatus, reference: str = ""
) -> None:
    """Paid starts the plan at once, with the limits that were offered when it was ordered."""
    order.status, order.reference, order.settled_at = status, reference, datetime.now(UTC)
    order.settled_by = actor.user.id if actor.user else None
    details = {"plan": order.plan_name, "status": status.value, "price": _plain(order.price)}
    if order.razorpay_payment_id:
        details["payment"] = order.razorpay_payment_id
    record(session, actor, AuditAction.ORDER_SETTLED, resource=("order", order.id), details=details)
    if status is OrderStatus.PAID:
        await _subscribe(
            session,
            order.user_id,
            product=order.product,
            plan_id=order.plan_id,
            days=order.period_days,
            order_id=order.id,
            plan_name=order.plan_name,
            text_limit=order.text_limit,
            image_limit=order.image_limit,
            audio_minutes=order.audio_minutes,
        )


async def settle_order(
    session: AsyncSession, actor: Actor, order_id: uuid.UUID, paid: bool, reference: str
) -> None:
    order = await session.get(PlanOrder, order_id, with_for_update=True)
    if order is None:
        raise NotFoundError("This order does not exist.")
    must_wait(order)
    await _settle(session, actor, order, OrderStatus.PAID if paid else OrderStatus.DECLINED, reference)
    await session.commit()


async def payment_received(session: AsyncSession, order_id: uuid.UUID, payment_id: str) -> PlanOrder:
    """The money is there, so the plan starts: also when the order was taken back while the payment ran.

    An order that an administrator has confirmed already keeps only the number, to give the money back.
    """
    order = await session.get(PlanOrder, order_id, with_for_update=True)
    if order is None:
        raise NotFoundError("This order does not exist.")
    if order.razorpay_payment_id is None:
        order.razorpay_payment_id = payment_id
        if order.status is not OrderStatus.PAID:
            await _settle(session, Actor(), order, OrderStatus.PAID)
        await session.commit()
    return order


async def _subscribe(
    session: AsyncSession, user_id: uuid.UUID, *, product: Product, days: int, **values: Any
) -> Subscription:
    """The same plan again follows the running one. Another plan replaces it now."""
    await session.get(User, user_id, with_for_update=True)
    now = datetime.now(UTC)
    query = select(Subscription).where(
        Subscription.user_id == user_id, Subscription.product == product, *_running(now)
    )
    starts = now
    for running in (await session.scalars(query)).all():
        if running.plan_id == values["plan_id"]:
            starts = max(starts, running.ends_at)
        else:
            running.ended_early_at = now
    new = Subscription(
        user_id=user_id, product=product, starts_at=starts, ends_at=starts + timedelta(days=days), **values
    )
    session.add(new)
    await session.flush()
    return new


# --- What administrators give ----------------------------------------------------------------------


async def _user(session: AsyncSession, user_id: uuid.UUID) -> User:
    user = await session.get(User, user_id)
    if user is None or user.status is UserStatus.DELETED:
        raise NotFoundError("This user does not exist.")
    return user


async def user_access(session: AsyncSession, user_id: uuid.UUID) -> UserAccess:
    user, now = await _user(session, user_id), datetime.now(UTC)
    found = await access.load(session, [user])
    grants = (
        select(AllowanceGrant)
        .where(AllowanceGrant.user_id == user_id, access.grant_counts(now))
        .order_by(AllowanceGrant.created_at.desc())
    )
    subscriptions = (
        select(Subscription)
        .where(Subscription.user_id == user_id)
        .order_by(Subscription.starts_at.desc())
        .limit(20)
    )
    return UserAccess(
        access=[one.describe(now) for one in found.values()],
        grants=[GrantOut.model_validate(one) for one in (await session.scalars(grants)).all()],
        subscriptions=[
            SubscriptionOut.model_validate(one) for one in (await session.scalars(subscriptions)).all()
        ],
    )


async def give(session: AsyncSession, actor: Actor, user_id: uuid.UUID, values: GrantInput) -> None:
    user = await _user(session, user_id)
    fields = values.model_dump(exclude={"days"})
    ends = datetime.now(UTC) + timedelta(days=values.days) if values.days else None
    grant = AllowanceGrant(
        user_id=user_id, expires_at=ends, given_by=actor.user.id if actor.user else None, **fields
    )
    session.add(grant)
    details = {"user": user.email, **values.model_dump(mode="json", exclude_defaults=True)}
    record(session, actor, AuditAction.ACCESS_GIVEN, resource=("user", user_id), details=details)
    await session.commit()


async def take_back(session: AsyncSession, actor: Actor, user_id: uuid.UUID, grant_id: uuid.UUID) -> None:
    grant = await session.get(AllowanceGrant, grant_id, with_for_update=True)
    now = datetime.now(UTC)
    if grant is None or grant.user_id != user_id:
        raise NotFoundError("This extra does not exist.")
    if grant.expires_at is None or grant.expires_at > now:
        grant.expires_at = now
        details = {"product": grant.product.value, "note": grant.note}
        record(session, actor, AuditAction.ACCESS_ENDED, resource=("user", user_id), details=details)
        await session.commit()


async def give_plan(
    session: AsyncSession, actor: Actor, user_id: uuid.UUID, plan_id: uuid.UUID, days: int | None
) -> None:
    user, plan = await _user(session, user_id), await _plan(session, plan_id)
    if plan.is_free or plan.period_days is None:
        raise InvalidInputError("Everybody has the free plan already. Choose a paid one.")
    given = await _subscribe(
        session,
        user_id,
        product=plan.product,
        plan_id=plan.id,
        days=days or plan.period_days,
        plan_name=plan.name,
        text_limit=plan.text_limit,
        image_limit=plan.image_limit,
        audio_minutes=plan.audio_minutes,
    )
    details = {"user": user.email, "plan": plan.name, "until": given.ends_at.date().isoformat()}
    record(session, actor, AuditAction.ACCESS_GIVEN, resource=("user", user_id), details=details)
    await session.commit()


async def end_plan(
    session: AsyncSession, actor: Actor, user_id: uuid.UUID, subscription_id: uuid.UUID
) -> None:
    found = await session.get(Subscription, subscription_id, with_for_update=True)
    if found is None or found.user_id != user_id:
        raise NotFoundError("This plan does not exist.")
    now = datetime.now(UTC)
    if found.ended_early_at is None and found.ends_at > now:
        found.ended_early_at = now
        details = {"plan": found.plan_name, "product": found.product.value}
        record(session, actor, AuditAction.ACCESS_ENDED, resource=("user", user_id), details=details)
        await session.commit()


# --- Customers -----------------------------------------------------------------------------------


async def customers(
    session: AsyncSession, search: str | None, limit: int, offset: int
) -> tuple[list[CustomerOut], int]:
    """Everybody with an account, those who cost most in the last days first."""
    now = datetime.now(UTC)
    recent = (
        select(
            UsageRecord.user_id,
            func.count().label("requests"),
            func.coalesce(func.sum(UsageRecord.estimated_cost), 0).label("cost"),
        )
        .where(UsageRecord.created_at >= now - timedelta(days=CUSTOMER_DAYS))
        .group_by(UsageRecord.user_id)
        .subquery()
    )
    last = select(func.max(UsageRecord.created_at)).where(UsageRecord.user_id == User.id).scalar_subquery()
    where = [User.status != UserStatus.DELETED]
    if search:
        where.append(
            or_(
                User.email.icontains(search, autoescape=True),
                User.full_name.icontains(search, autoescape=True),
            )
        )
    total = await session.scalar(select(func.count()).select_from(User).where(*where)) or 0
    requests, cost = func.coalesce(recent.c.requests, 0), func.coalesce(recent.c.cost, 0)
    query = (
        select(User, requests, cost, last)
        .outerjoin(recent, recent.c.user_id == User.id)
        .where(*where)
        .order_by(cost.desc(), requests.desc(), User.created_at.desc(), User.id)
        .limit(limit)
        .offset(offset)
    )
    rows = (await session.execute(query)).all()
    found = await access.load(session, [user for user, *_ in rows])
    return [
        CustomerOut(
            id=user.id,
            email=user.email,
            full_name=user.full_name,
            created_at=user.created_at,
            last_asked_at=asked,
            requests=count,
            cost=spent,
            access=[found[user.id, product].describe(now) for product in Product],
        )
        for user, count, spent, asked in rows
    ], total

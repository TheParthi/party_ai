"""Plans, orders and allowances: for the website, for the applications, and for administrators."""

import asyncio
import uuid
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.responses import FileResponse

from app.api.deps import (
    AdminPrincipal,
    CurrentPrincipal,
    DbDep,
    GoogleDep,
    MailDep,
    PaymentsDep,
    ProvidersDep,
    SessionsDep,
    SettingsDep,
)
from app.core import rate_limit
from app.core.errors import NotFoundError
from app.models.enums import OrderStatus, Product
from app.schemas.common import Page
from app.schemas.plans import (
    Account,
    AdminOrder,
    CustomerOut,
    DownloadPlatform,
    GrantInput,
    OrderInput,
    OrderOut,
    PaymentOut,
    PaymentProof,
    PaymentStatus,
    PlanCreate,
    PlanDetail,
    PlanFields,
    PlanOut,
    ProductAccess,
    PublicProduct,
    PublicSite,
    SettleInput,
    SubscriptionInput,
    UserAccess,
)
from app.services import access, downloads, plans
from app.services.settings import RuntimeSettings

router = APIRouter(tags=["plans"])

ORDERS = rate_limit.Limit("orders", 20, 3_600)
PAYMENTS = rate_limit.Limit("payments", 30, 3_600)
CHECKS = rate_limit.Limit("payment_checks", 120, 3_600)
DOWNLOADS = rate_limit.Limit("downloads", 30, 3_600)


@router.get("/public/site")
async def public_site(
    db: DbDep,
    settings: SettingsDep,
    payments: PaymentsDep,
    mail: MailDep,
    google: GoogleDep,
    providers: ProvidersDep,
) -> PublicSite:
    """Prices, free limits, what can be downloaded, and who runs Party. Anybody may read this."""
    runtime = await RuntimeSettings.load(db)
    offered = [PlanOut.model_validate(plan) for plan in await plans.public_plans(db)]
    files = await asyncio.to_thread(downloads.packages, settings.downloads_dir)
    free = {
        Product.EXTENSION: runtime.extension_free_for_all,
        Product.DESKTOP: runtime.desktop_free_for_all,
    }
    return PublicSite(
        signup_enabled=runtime.signup_enabled,
        password_links=mail.is_set_up,
        google_sign_in=google.is_set_up,
        online_payment=payments.offered(runtime),
        website_url=settings.website_url,
        business_name=runtime.business_name,
        business_address=runtime.business_address,
        support_email=runtime.support_email,
        support_phone=runtime.support_phone,
        complaints_person=runtime.complaints_person,
        refund_days=runtime.refund_days,
        conversation_days=runtime.conversation_retention_days,
        image_days=runtime.image_retention_days,
        ai_providers=await providers.companies_asked(db),
        products=[
            PublicProduct(
                product=product,
                free_for_all=free[product],
                plans=[plan for plan in offered if plan.product is product],
                downloads=[one.about for one in files.values() if one.about.product is product],
                store_url=runtime.extension_store_url if product is Product.EXTENSION else "",
            )
            for product in Product
        ],
    )


# --- The signed-in person --------------------------------------------------------------------------


@router.get("/account")
async def my_account(principal: CurrentPrincipal, db: DbDep) -> Account:
    runtime = await RuntimeSettings.load(db)
    now = datetime.now(UTC)
    found = await access.load(db, [principal.user])
    return Account(
        access=[one.describe(now) for one in found.values()],
        orders=await plans.own_orders(db, principal.user.id),
        payment_note=runtime.payment_note,
        support_email=runtime.support_email,
    )


@router.get("/account/allowance")
async def my_allowance(principal: CurrentPrincipal, db: DbDep) -> ProductAccess:
    """What is left in the program that asks."""
    return (await access.access_of(db, principal.user, principal.product)).describe(datetime.now(UTC))


@router.post("/account/orders", status_code=201)
async def order_plan(
    body: OrderInput, principal: CurrentPrincipal, db: DbDep, sessions: SessionsDep
) -> OrderOut:
    """Ask to buy a plan. It starts when it is paid here, or when an administrator has seen the payment."""
    message = "You have placed many orders. Wait an hour and try again."
    await rate_limit.hit(sessions, ORDERS, str(principal.user.id), message)
    return OrderOut.model_validate(await plans.place_order(db, principal.actor, principal.user, body.plan_id))


@router.delete("/account/orders/{order_id}", status_code=204)
async def cancel_my_order(order_id: uuid.UUID, principal: CurrentPrincipal, db: DbDep) -> None:
    await plans.cancel_order(db, principal.actor, principal.user, order_id)


@router.post("/account/orders/{order_id}/payment")
async def start_payment(
    order_id: uuid.UUID, principal: CurrentPrincipal, db: DbDep, payments: PaymentsDep, sessions: SessionsDep
) -> PaymentOut:
    """Make the order at Razorpay that its payment window is opened with. The price comes from our order."""
    message = "You have tried to pay many times. Wait an hour and try again."
    await rate_limit.hit(sessions, PAYMENTS, str(principal.user.id), message)
    await db.commit()  # give the connection back before waiting for Razorpay
    return await payments.start(principal.user, order_id)


@router.post("/account/orders/{order_id}/payment/verify")
async def verify_payment(
    order_id: uuid.UUID, body: PaymentProof, principal: CurrentPrincipal, db: DbDep, payments: PaymentsDep
) -> OrderOut:
    """The payment window reported success. The plan starts if Razorpay signed that and has the money."""
    await db.commit()
    return OrderOut.model_validate(await payments.confirm(principal.user, order_id, body))


@router.post("/account/orders/{order_id}/payment/check")
async def check_payment(
    order_id: uuid.UUID, principal: CurrentPrincipal, db: DbDep, payments: PaymentsDep, sessions: SessionsDep
) -> OrderOut:
    """Ask Razorpay about a payment that was started, for somebody who paid and lost the connection."""
    message = "This was asked many times. Wait an hour and try again."
    await rate_limit.hit(sessions, CHECKS, str(principal.user.id), message)
    await db.commit()
    return OrderOut.model_validate(await payments.check(principal.user, order_id))


@router.get(
    "/downloads/{platform}",
    response_class=FileResponse,
    responses={200: {"content": {"application/octet-stream": {}}}},
)
async def download(
    platform: DownloadPlatform, principal: CurrentPrincipal, settings: SettingsDep, sessions: SessionsDep
) -> FileResponse:
    """The newest package. Only for people who have signed in."""
    message = "You have downloaded this many times. Wait an hour and try again."
    await rate_limit.hit(sessions, DOWNLOADS, str(principal.user.id), message)
    found = (await asyncio.to_thread(downloads.packages, settings.downloads_dir)).get(platform)
    if found is None:
        raise NotFoundError("There is no package for this platform at the moment.")
    return FileResponse(
        found.path,
        filename=found.about.file_name,
        media_type="application/octet-stream",
        headers={"Cache-Control": "private, no-store"},
    )


# --- Administrators ----------------------------------------------------------------------------------


@router.get("/plans")
async def list_plans(_: AdminPrincipal, db: DbDep) -> list[PlanDetail]:
    """Every plan, also those that are hidden from the website."""
    return await plans.list_plans(db)


@router.post("/plans", status_code=201)
async def create_plan(body: PlanCreate, principal: AdminPrincipal, db: DbDep) -> PlanOut:
    return PlanOut.model_validate(await plans.create_plan(db, principal.actor, body.model_dump()))


@router.put("/plans/{plan_id}")
async def update_plan(plan_id: uuid.UUID, body: PlanFields, principal: AdminPrincipal, db: DbDep) -> PlanOut:
    """The website shows the change at once. Plans that were sold already stay as they were sold."""
    return PlanOut.model_validate(await plans.update_plan(db, principal.actor, plan_id, body.model_dump()))


@router.delete("/plans/{plan_id}", status_code=204)
async def delete_plan(plan_id: uuid.UUID, principal: AdminPrincipal, db: DbDep) -> None:
    await plans.delete_plan(db, principal.actor, plan_id)


@router.get("/orders")
async def list_orders(
    _: AdminPrincipal,
    db: DbDep,
    status: OrderStatus | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[AdminOrder]:
    items, total = await plans.list_orders(db, status, limit, offset)
    return Page(items=items, total=total, limit=limit, offset=offset)


@router.post("/orders/{order_id}/confirm", status_code=204)
async def confirm_order(order_id: uuid.UUID, body: SettleInput, principal: AdminPrincipal, db: DbDep) -> None:
    """The money has arrived. The plan starts now."""
    await plans.settle_order(db, principal.actor, order_id, True, body.reference)


@router.post("/orders/{order_id}/decline", status_code=204)
async def decline_order(order_id: uuid.UUID, body: SettleInput, principal: AdminPrincipal, db: DbDep) -> None:
    await plans.settle_order(db, principal.actor, order_id, False, body.reference)


@router.get("/payments/status")
async def payment_status(_: AdminPrincipal, db: DbDep, payments: PaymentsDep) -> PaymentStatus:
    """Whether people can pay on the website, and whether Razorpay takes the keys."""
    await db.commit()
    return await payments.status()


@router.get("/customers")
async def list_customers(
    _: AdminPrincipal,
    db: DbDep,
    search: Annotated[str | None, Query(max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[CustomerOut]:
    """Who uses how much of what they may, and when it runs out."""
    items, total = await plans.customers(db, (search or "").strip() or None, limit, offset)
    return Page(items=items, total=total, limit=limit, offset=offset)


@router.get("/users/{user_id}/access")
async def get_access(user_id: uuid.UUID, _: AdminPrincipal, db: DbDep) -> UserAccess:
    return await plans.user_access(db, user_id)


@router.post("/users/{user_id}/grants", status_code=201)
async def give_extra(
    user_id: uuid.UUID, body: GrantInput, principal: AdminPrincipal, db: DbDep
) -> UserAccess:
    """Add answers or minutes for one person, or lift their limits."""
    await plans.give(db, principal.actor, user_id, body)
    return await plans.user_access(db, user_id)


@router.delete("/users/{user_id}/grants/{grant_id}")
async def take_extra_back(
    user_id: uuid.UUID, grant_id: uuid.UUID, principal: AdminPrincipal, db: DbDep
) -> UserAccess:
    await plans.take_back(db, principal.actor, user_id, grant_id)
    return await plans.user_access(db, user_id)


@router.post("/users/{user_id}/subscriptions", status_code=201)
async def give_plan(
    user_id: uuid.UUID, body: SubscriptionInput, principal: AdminPrincipal, db: DbDep
) -> UserAccess:
    """Start a paid plan without an order."""
    await plans.give_plan(db, principal.actor, user_id, body.plan_id, body.days)
    return await plans.user_access(db, user_id)


@router.post("/users/{user_id}/subscriptions/{subscription_id}/end")
async def end_plan(
    user_id: uuid.UUID, subscription_id: uuid.UUID, principal: AdminPrincipal, db: DbDep
) -> UserAccess:
    await plans.end_plan(db, principal.actor, user_id, subscription_id)
    return await plans.user_access(db, user_id)

"""Who may use how much, and counting it.

The limits come from the first of these that applies: an administrator's own account, a product that is
free for everybody, limits lifted for one person, a paid plan, the free plan. Whatever an administrator
gave as an extra is added on top.
"""

import uuid
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from sqlalchemy import ColumnElement, func, or_, select, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.core.periods import forecast
from app.db.session import SessionFactory
from app.models import AllowanceGrant, AllowanceUsage, Plan, Subscription, User
from app.models.enums import AllowanceKind, Client, Product
from app.schemas.plans import AccessSource, Allowance, ProductAccess
from app.services.settings import RuntimeSettings

NAMES = {Product.EXTENSION: "browser extension", Product.DESKTOP: "desktop application"}
_THINGS = {
    AllowanceKind.TEXT: "answers to text",
    AllowanceKind.IMAGE: "answers to pictures",
    AllowanceKind.AUDIO: "minutes of listening",
}
_SHORTEST_PACE = timedelta(days=1)
"""A pace is not worked out from less time than this."""


class AllowanceUsedError(AppError):
    """Clients offer the plans when they see this code."""

    status_code = 402
    code = "allowance_used"


@dataclass
class Access:
    """What one person may use of one product now."""

    user_id: uuid.UUID
    product: Product
    source: AccessSource
    plan_name: str | None
    limits: dict[AllowanceKind, int | None]
    """Answers, or seconds of sound."""
    extra: dict[AllowanceKind, int]
    period_start: datetime
    renews_at: datetime | None
    ends_at: datetime | None
    used: dict[AllowanceKind, int] = field(default_factory=dict)

    def left(self, kind: AllowanceKind) -> int | None:
        limit = self.limits[kind]
        return None if limit is None else max(limit - self.used.get(kind, 0), 0)

    def describe(self, now: datetime) -> ProductAccess:
        return ProductAccess(
            product=self.product,
            source=self.source,
            plan_name=self.plan_name,
            allowances=[
                Allowance(
                    kind=kind,
                    used=self.used.get(kind, 0),
                    limit=self.limits[kind],
                    extra=self.extra[kind],
                    runs_out_at=self._runs_out(kind, now),
                )
                for kind in AllowanceKind
            ],
            renews_at=self.renews_at,
            ends_at=self.ends_at,
        )

    def _runs_out(self, kind: AllowanceKind, now: datetime) -> datetime | None:
        used, left = self.used.get(kind, 0), self.left(kind)
        if not used or left is None:
            return None
        if left == 0:
            return now
        when = forecast(left, used, max(now - self.period_start, _SHORTEST_PACE), now)
        return when if when and (self.renews_at is None or when < self.renews_at) else None

    def refusal(self, kind: AllowanceKind) -> AllowanceUsedError:
        name = NAMES[self.product]
        if self.source is AccessSource.NONE:
            return AllowanceUsedError(f"You have no plan for the {name}. Choose one on the website.")
        limit = self.limits[kind] or 0
        if not limit:
            return AllowanceUsedError(f"Your plan for the {name} has no {_THINGS[kind]}.")
        amount = limit // 60 if kind is AllowanceKind.AUDIO else limit
        again = f" They start anew on {self.renews_at:%d %B}." if self.renews_at else ""
        return AllowanceUsedError(f"You have used all {amount} {_THINGS[kind]} of your plan.{again}")


def product_of(client: Client | None) -> Product:
    """Which allowance a program uses. The website and the admin panel never ask a model."""
    return Product.DESKTOP if client is Client.DESKTOP else Product.EXTENSION


def _period(start: datetime, days: int | None, now: datetime) -> tuple[datetime, datetime | None]:
    if days is None:
        return start, None
    length = timedelta(days=days)
    # The clock of the database may be a little ahead of ours.
    begin = start + max((now - start) // length, 0) * length
    return begin, begin + length


def _limits(of: Plan | Subscription) -> dict[AllowanceKind, int | None]:
    return {
        AllowanceKind.TEXT: of.text_limit,
        AllowanceKind.IMAGE: of.image_limit,
        AllowanceKind.AUDIO: None if of.audio_minutes is None else of.audio_minutes * 60,
    }


_NO_LIMITS: dict[AllowanceKind, int | None] = dict.fromkeys(AllowanceKind)


def grant_counts(now: datetime) -> ColumnElement[bool]:
    return or_(AllowanceGrant.expires_at.is_(None), AllowanceGrant.expires_at > now)


async def load(
    session: AsyncSession, users: Sequence[User], products: Sequence[Product] = tuple(Product)
) -> dict[tuple[uuid.UUID, Product], Access]:
    """For many people at once, in a fixed number of queries."""
    now = datetime.now(UTC)
    ids = [user.id for user in users]
    settings = await RuntimeSettings.load(session)
    open_to_all = {
        Product.EXTENSION: settings.extension_free_for_all,
        Product.DESKTOP: settings.desktop_free_for_all,
    }
    free = {
        plan.product: plan
        for plan in (await session.scalars(select(Plan).where(Plan.is_free, Plan.is_public))).all()
    }
    grants: dict[tuple[uuid.UUID, Product], list[AllowanceGrant]] = defaultdict(list)
    query = select(AllowanceGrant).where(AllowanceGrant.user_id.in_(ids), grant_counts(now))
    for grant in (await session.scalars(query)).all():
        grants[grant.user_id, grant.product].append(grant)
    paid: dict[tuple[uuid.UUID, Product], Subscription] = {}
    running = (
        select(Subscription)
        .where(
            Subscription.user_id.in_(ids),
            Subscription.starts_at <= now,
            Subscription.ends_at > now,
            Subscription.ended_early_at.is_(None),
        )
        .order_by(Subscription.starts_at)
    )
    for subscription in (await session.scalars(running)).all():
        paid[subscription.user_id, subscription.product] = subscription

    found = {}
    for user in users:
        for product in products:
            key = (user.id, product)
            access = _resolve(user, product, now, free.get(product), paid.get(key), open_to_all[product])
            for grant in grants[key]:
                _add(access, grant)
            found[key] = access
    await _read_usage(session, found)
    return found


def _resolve(
    user: User,
    product: Product,
    now: datetime,
    free: Plan | None,
    paid: Subscription | None,
    open_to_all: bool,
) -> Access:
    if paid:
        source, name, limits = AccessSource.PAID, paid.plan_name, _limits(paid)
        begin, renews, ends = paid.starts_at, None, paid.ends_at
    elif free:
        source, name, limits = AccessSource.FREE, free.name, _limits(free)
        begin, renews = _period(user.created_at, free.period_days, now)
        ends = None
    else:
        source, name, limits = AccessSource.NONE, None, dict.fromkeys(AllowanceKind, 0)
        begin, renews, ends = user.created_at, None, None
    if user.is_admin or open_to_all:
        source = AccessSource.ADMINISTRATOR if user.is_admin else AccessSource.FREE_FOR_ALL
        limits = dict(_NO_LIMITS)
    return Access(
        user.id, product, source, name, limits, dict.fromkeys(AllowanceKind, 0), begin, renews, ends
    )


def _add(access: Access, grant: AllowanceGrant) -> None:
    if grant.is_unlimited and access.source not in {AccessSource.ADMINISTRATOR, AccessSource.FREE_FOR_ALL}:
        access.source, access.limits = AccessSource.GIVEN, dict(_NO_LIMITS)
    extra = {
        AllowanceKind.TEXT: grant.text_extra,
        AllowanceKind.IMAGE: grant.image_extra,
        AllowanceKind.AUDIO: grant.audio_minutes_extra * 60,
    }
    for kind, more in extra.items():
        limit = access.limits[kind]
        if limit is not None:
            access.limits[kind] = limit + more
            access.extra[kind] += more


async def _read_usage(session: AsyncSession, found: dict[tuple[uuid.UUID, Product], Access]) -> None:
    if not found:
        return
    keys = [(access.user_id, access.product, access.period_start) for access in found.values()]
    columns = tuple_(AllowanceUsage.user_id, AllowanceUsage.product, AllowanceUsage.period_start)
    for row in (await session.scalars(select(AllowanceUsage).where(columns.in_(keys)))).all():
        found[row.user_id, row.product].used[row.kind] = row.used


async def access_of(session: AsyncSession, user: User, product: Product) -> Access:
    return (await load(session, [user], [product]))[user.id, product]


async def check(session: AsyncSession, user: User, product: Product, kind: AllowanceKind) -> Access:
    """Refuse early, before anything is prepared. Only ``spend`` really counts."""
    access = await access_of(session, user, product)
    if access.left(kind) == 0:
        raise access.refusal(kind)
    return access


async def spend(sessions: SessionFactory, access: Access, kind: AllowanceKind, amount: int = 1) -> None:
    """Count it, or refuse. Two requests at the same moment cannot both take the last one."""
    limit = access.limits[kind]
    if limit is not None and amount > limit:
        raise access.refusal(kind)
    statement = insert(AllowanceUsage).values(**_key(access, kind), used=amount)
    statement = statement.on_conflict_do_update(
        index_elements=list(_key(access, kind)),
        set_={"used": AllowanceUsage.used + amount},
        where=None if limit is None else AllowanceUsage.used + amount <= limit,
    )
    async with sessions.begin() as session:
        counted = await session.scalar(statement.returning(AllowanceUsage.used))
    if counted is None:
        access.used[kind] = limit or 0
        raise access.refusal(kind)
    access.used[kind] = counted


async def add_sound(sessions: SessionFactory, access: Access, seconds: int) -> None:
    """Sound was heard already, so it counts even when it goes a little past the limit."""
    kind = AllowanceKind.AUDIO
    statement = insert(AllowanceUsage).values(**_key(access, kind), used=seconds)
    statement = statement.on_conflict_do_update(
        index_elements=list(_key(access, kind)), set_={"used": AllowanceUsage.used + seconds}
    )
    async with sessions.begin() as session:
        access.used[kind] = (await session.execute(statement.returning(AllowanceUsage.used))).scalar_one()


async def give_back(sessions: SessionFactory, access: Access, kind: AllowanceKind, amount: int = 1) -> None:
    """An answer that failed costs nothing."""
    async with sessions.begin() as session:
        await session.execute(
            update(AllowanceUsage)
            .where(*(getattr(AllowanceUsage, name) == value for name, value in _key(access, kind).items()))
            .values(used=func.greatest(AllowanceUsage.used - amount, 0))
        )


def _key(access: Access, kind: AllowanceKind) -> dict[str, object]:
    return {
        "user_id": access.user_id,
        "product": access.product,
        "kind": kind,
        "period_start": access.period_start,
    }

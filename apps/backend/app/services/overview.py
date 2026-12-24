"""Figures for the overview page. All of them come from stored records."""

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.periods import period_start
from app.models import AiModel, AuditLog, Provider, ProviderCredential, UsageRecord, User
from app.models.enums import (
    BudgetPeriod,
    CostStatus,
    CredentialStatus,
    TokenSource,
    UsageStatus,
    UserStatus,
)
from app.schemas.admin import AuditEntry, MonthUsage, Overview, ProviderCounts, ProviderHealth, UserCounts
from app.services.budgets import monthly_budget_status
from app.services.flags import ai_is_enabled
from app.services.settings import RuntimeSettings


async def month_usage(session: AsyncSession, settings: RuntimeSettings) -> MonthUsage:
    since = period_start(BudgetPeriod.MONTHLY, settings.timezone)
    status, count = UsageRecord.status, func.count()
    row = (
        await session.execute(
            select(
                count,
                count.filter(status == UsageStatus.SUCCESS),
                count.filter(status == UsageStatus.FAILED),
                count.filter(status == UsageStatus.CANCELLED),
                count.filter(status == UsageStatus.REJECTED),
                func.coalesce(func.sum(UsageRecord.total_tokens), 0),
                count.filter(
                    status == UsageStatus.SUCCESS, UsageRecord.token_source == TokenSource.UNAVAILABLE
                ),
                func.coalesce(func.sum(UsageRecord.estimated_cost), 0),
                count.filter(UsageRecord.cost_status == CostStatus.UNAVAILABLE),
            ).where(UsageRecord.created_at >= since)
        )
    ).one()
    return MonthUsage(
        since=since,
        requests=row[0],
        succeeded=row[1],
        failed=row[2],
        cancelled=row[3],
        rejected=row[4],
        total_tokens=row[5],
        requests_without_tokens=row[6],
        estimated_cost=row[7],
        requests_without_cost=row[8],
        currency=settings.currency,
    )


async def build_overview(session: AsyncSession) -> Overview:
    settings = await RuntimeSettings.load(session)
    count = func.count()
    accounts = select(count, count.filter(User.status == UserStatus.ACTIVE))
    users = (await session.execute(accounts.where(User.status != UserStatus.DELETED))).one()
    providers = (
        await session.scalars(select(Provider).order_by(Provider.is_enabled.desc(), Provider.name))
    ).all()
    configured = await session.scalar(
        select(count).where(ProviderCredential.status == CredentialStatus.ACTIVE)
    )
    active_models = await session.scalar(
        select(count).select_from(AiModel).join(Provider).where(AiModel.is_enabled, Provider.is_enabled)
    )
    activity = (await session.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(8))).all()
    return Overview(
        ai_enabled=await ai_is_enabled(session),
        users=UserCounts(total=users[0], active=users[1]),
        providers=ProviderCounts(
            total=len(providers), configured=configured or 0, enabled=sum(p.is_enabled for p in providers)
        ),
        active_models=active_models or 0,
        month=await month_usage(session, settings),
        monthly_budget=await monthly_budget_status(session, settings.timezone),
        provider_health=[ProviderHealth.model_validate(p) for p in providers],
        recent_activity=[AuditEntry.model_validate(entry) for entry in activity],
    )

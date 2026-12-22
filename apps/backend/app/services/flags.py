import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import FeatureFlag
from app.services.audit import Actor, AuditAction, record

AI_REQUESTS = "ai_requests"


async def ai_is_enabled(session: AsyncSession) -> bool:
    """A missing flag counts as off."""
    query = select(FeatureFlag.is_enabled).where(FeatureFlag.key == AI_REQUESTS)
    return bool(await session.scalar(query))


async def set_ai_enabled(session: AsyncSession, actor: Actor, user_id: uuid.UUID, enabled: bool) -> None:
    query = select(FeatureFlag).where(FeatureFlag.key == AI_REQUESTS).with_for_update()
    flag = (await session.scalars(query)).one()
    if flag.is_enabled != enabled:
        flag.is_enabled = enabled
        flag.updated_by = user_id
        record(session, actor, AuditAction.AI_ENABLED if enabled else AuditAction.AI_DISABLED)
        await session.commit()

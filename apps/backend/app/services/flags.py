from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import FeatureFlag

AI_REQUESTS = "ai_requests"


async def ai_is_enabled(session: AsyncSession) -> bool:
    """A missing flag counts as off."""
    query = select(FeatureFlag.is_enabled).where(FeatureFlag.key == AI_REQUESTS)
    return bool(await session.scalar(query))

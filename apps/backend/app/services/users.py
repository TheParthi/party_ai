"""User accounts and roles."""

import uuid

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError
from app.core.security import hash_password
from app.models import Role, User, UserRole
from app.models.enums import RoleName


async def set_role(
    session: AsyncSession, user: User, role: RoleName, assigned_by: uuid.UUID | None = None
) -> None:
    role_id = (await session.scalars(select(Role.id).where(Role.name == role))).one()
    await session.execute(delete(UserRole).where(UserRole.user_id == user.id))
    session.add(UserRole(user_id=user.id, role_id=role_id, assigned_by=assigned_by))
    await session.flush()
    await session.refresh(user, ["roles"])


async def create_user(
    session: AsyncSession,
    *,
    email: str,
    full_name: str,
    password: str,
    role: RoleName,
    assigned_by: uuid.UUID | None = None,
) -> User:
    user_id = await session.scalar(
        insert(User)
        .values(
            id=uuid.uuid4(), email=email, full_name=full_name, password_hash=await hash_password(password)
        )
        .on_conflict_do_nothing(index_elements=[User.email])
        .returning(User.id)
    )
    if user_id is None:
        raise ConflictError("An account with this email already exists.", code="email_in_use")
    user = await session.get_one(User, user_id)
    await set_role(session, user, role, assigned_by)
    return user

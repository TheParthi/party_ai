"""Conversations. Every function takes the owner's id, so another user's conversation is simply not found."""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.prompts import PreparedImage
from app.core.errors import NotFoundError
from app.models import Conversation, ConversationMessage, UsageRecord, User
from app.models.enums import MessageAuthor, MessageStatus, TaskType, UserStatus
from app.services.images import keep
from app.services.settings import RuntimeSettings

_TITLE_LENGTH = 60


def title_from(message: str) -> str:
    line = " ".join(message.split())
    return line if len(line) <= _TITLE_LENGTH else line[: _TITLE_LENGTH - 1].rstrip() + "…"


def title_of(question: str, details: dict[str, Any] | None) -> str:
    """An answered text names its conversation itself: "Answer this question." would name them all."""
    details = details or {}
    if details.get("kind") and details.get("source"):
        return title_from(details.get("note") or details["source"]["text"])
    return title_from(question)


async def create(session: AsyncSession, owner_id: uuid.UUID, title: str) -> Conversation:
    conversation = Conversation(user_id=owner_id, title=title)
    session.add(conversation)
    await session.commit()
    return conversation


async def get(session: AsyncSession, owner_id: uuid.UUID, conversation_id: uuid.UUID) -> Conversation:
    query = select(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == owner_id)
    conversation = await session.scalar(query)
    if conversation is None:
        raise NotFoundError("This conversation does not exist.")
    return conversation


async def list_for(
    session: AsyncSession, owner_id: uuid.UUID, limit: int, offset: int, search: str = ""
) -> tuple[list[Conversation], int]:
    """Newest first. ``search`` looks in titles and messages."""
    wanted = [Conversation.user_id == owner_id]
    if search:
        in_messages = select(ConversationMessage.id).where(
            ConversationMessage.conversation_id == Conversation.id,
            ConversationMessage.content.icontains(search, autoescape=True),
        )
        wanted.append(or_(Conversation.title.icontains(search, autoescape=True), in_messages.exists()))
    total = await session.scalar(select(func.count()).select_from(Conversation).where(*wanted)) or 0
    query = select(Conversation).where(*wanted).order_by(Conversation.updated_at.desc(), Conversation.id)
    return list((await session.scalars(query.limit(limit).offset(offset))).all()), total


async def messages(
    session: AsyncSession, conversation_id: uuid.UUID, limit: int, offset: int = 0, after: int = 0
) -> tuple[list[ConversationMessage], int]:
    """A page counted from the newest message, returned in reading order."""
    here = (ConversationMessage.conversation_id == conversation_id, ConversationMessage.sequence > after)
    total = await session.scalar(select(func.count()).select_from(ConversationMessage).where(*here)) or 0
    query = select(ConversationMessage).where(*here).order_by(ConversationMessage.sequence.desc())
    newest_first = (await session.scalars(query.limit(limit).offset(offset))).all()
    return list(reversed(newest_first)), total


async def is_about_images(session: AsyncSession, owner_id: uuid.UUID, conversation_id: uuid.UUID) -> bool:
    """Whether the last question came with images."""
    await get(session, owner_id, conversation_id)
    query = (
        select(ConversationMessage.task_type)
        .where(
            ConversationMessage.conversation_id == conversation_id,
            ConversationMessage.author == MessageAuthor.USER,
        )
        .order_by(ConversationMessage.sequence.desc())
        .limit(1)
    )
    return await session.scalar(query) is TaskType.IMAGE


async def rename(
    session: AsyncSession, owner_id: uuid.UUID, conversation_id: uuid.UUID, title: str
) -> Conversation:
    conversation = await get(session, owner_id, conversation_id)
    conversation.title = title
    await session.commit()
    await session.refresh(conversation)
    return conversation


async def remove_all(session: AsyncSession, owner_id: uuid.UUID) -> None:
    """Delete every conversation of this user for good."""
    await session.execute(delete(Conversation).where(Conversation.user_id == owner_id))
    await session.commit()


async def remove(session: AsyncSession, owner_id: uuid.UUID, conversation_id: uuid.UUID) -> None:
    """Delete the conversation and its messages for good. Usage figures stay, without any content."""
    query = delete(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == owner_id)
    if (await session.scalar(query.returning(Conversation.id))) is None:
        raise NotFoundError("This conversation does not exist.")
    await session.commit()


async def save_summary(
    session: AsyncSession, conversation_id: uuid.UUID, summary: str, through: int, request_id: uuid.UUID
) -> None:
    await session.execute(
        update(Conversation)
        # A slower, older summary must not replace a newer one. Writing notes is not activity of the user.
        .where(Conversation.id == conversation_id, Conversation.summary_through < through)
        .values(summary=summary, summary_through=through, updated_at=Conversation.updated_at)
    )
    await session.execute(
        update(UsageRecord)
        .where(UsageRecord.request_id == request_id)
        .values(
            conversation_id=select(Conversation.id)
            .where(Conversation.id == conversation_id)
            .scalar_subquery()
        )
    )
    await session.commit()


async def save_exchange(
    session: AsyncSession,
    *,
    owner_id: uuid.UUID,
    conversation_id: uuid.UUID,
    is_new: bool,
    question: str,
    task_type: TaskType,
    details: dict[str, Any],
    answer: str,
    answer_status: MessageStatus,
    code_checks: list[dict[str, Any]],
    model_name: str,
    request_id: uuid.UUID,
    images: Sequence[PreparedImage] = (),
    keep_images_with: RuntimeSettings | None = None,
    replace_last: bool = False,
    change_question: bool = False,
) -> uuid.UUID | None:
    """Store a question with its answer, or put the answer in place of the last one.

    ``change_question`` also stores how the question is asked now, for example as another kind.

    Images are kept only when ``keep_images_with`` gives the settings for it. Returns ``None`` if the
    conversation was deleted meanwhile.
    """
    if is_new:
        session.add(Conversation(id=conversation_id, user_id=owner_id, title=title_of(question, details)))
        await session.flush()
    # The row lock puts simultaneous exchanges in one conversation in order.
    query = select(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == owner_id)
    conversation = await session.scalar(query.with_for_update())
    if conversation is None:
        return None
    if replace_last:
        await session.execute(
            delete(ConversationMessage).where(
                ConversationMessage.id
                == select(ConversationMessage.id)
                .where(
                    ConversationMessage.conversation_id == conversation_id,
                    ConversationMessage.author == MessageAuthor.ASSISTANT,
                )
                .order_by(ConversationMessage.sequence.desc())
                .limit(1)
                .scalar_subquery()
            )
        )
    if replace_last and change_question:
        query_last = (
            select(ConversationMessage)
            .where(
                ConversationMessage.conversation_id == conversation_id,
                ConversationMessage.author == MessageAuthor.USER,
            )
            .order_by(ConversationMessage.sequence.desc())
            .limit(1)
        )
        if stored := await session.scalar(query_last):
            stored.content, stored.task_type, stored.details = question, task_type, details
    last = await session.scalar(
        select(func.max(ConversationMessage.sequence)).where(
            ConversationMessage.conversation_id == conversation_id
        )
    )
    next_free = (last or 0) + 1
    reply = ConversationMessage(
        id=uuid.uuid4(),
        conversation_id=conversation_id,
        sequence=next_free if replace_last else next_free + 1,
        author=MessageAuthor.ASSISTANT,
        content=answer,
        status=answer_status,
        code_checks=code_checks,
        model_name=model_name,
        request_id=request_id,
    )
    if not replace_last:
        asked = ConversationMessage(
            id=uuid.uuid4(),
            conversation_id=conversation_id,
            sequence=next_free,
            author=MessageAuthor.USER,
            content=question,
            task_type=task_type,
            details=details,
        )
        session.add(asked)
        if images and keep_images_with:
            await session.flush()
            keep(session, owner_id, asked.id, images, keep_images_with)
    session.add(reply)
    conversation.updated_at = func.now()
    await session.execute(
        update(UsageRecord)
        .where(UsageRecord.request_id == request_id)
        .values(conversation_id=conversation_id)
    )
    await session.commit()
    return reply.id


async def remove_expired(session: AsyncSession, settings: RuntimeSettings) -> None:
    """Delete conversations not used for as long as the administrator has set. Usage records stay."""
    # An answer that was still being written when its owner deleted the account.
    gone = select(User.id).where(User.status == UserStatus.DELETED)
    await session.execute(delete(Conversation).where(Conversation.user_id.in_(gone)))
    await session.commit()
    if settings.conversation_retention_days is None:
        return
    oldest = datetime.now(UTC) - timedelta(days=settings.conversation_retention_days)
    await session.execute(delete(Conversation).where(Conversation.updated_at < oldest))
    await session.commit()

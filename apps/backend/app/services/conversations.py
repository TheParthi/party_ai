"""Conversations. Every function takes the owner's id, so another user's conversation is simply not found."""

import uuid

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.models import Conversation, ConversationMessage, UsageRecord
from app.models.enums import MessageAuthor, MessageStatus

_TITLE_LENGTH = 60


def title_from(message: str) -> str:
    line = " ".join(message.split())
    return line if len(line) <= _TITLE_LENGTH else line[: _TITLE_LENGTH - 1].rstrip() + "…"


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
    session: AsyncSession, owner_id: uuid.UUID, limit: int, offset: int
) -> tuple[list[Conversation], int]:
    mine = Conversation.user_id == owner_id
    total = await session.scalar(select(func.count()).select_from(Conversation).where(mine)) or 0
    query = select(Conversation).where(mine).order_by(Conversation.updated_at.desc(), Conversation.id)
    return list((await session.scalars(query.limit(limit).offset(offset))).all()), total


async def messages(
    session: AsyncSession, conversation_id: uuid.UUID, limit: int, offset: int
) -> tuple[list[ConversationMessage], int]:
    """A page counted from the newest message, returned in reading order."""
    here = ConversationMessage.conversation_id == conversation_id
    total = await session.scalar(select(func.count()).select_from(ConversationMessage).where(here)) or 0
    query = select(ConversationMessage).where(here).order_by(ConversationMessage.sequence.desc())
    newest_first = (await session.scalars(query.limit(limit).offset(offset))).all()
    return list(reversed(newest_first)), total


async def remove(session: AsyncSession, owner_id: uuid.UUID, conversation_id: uuid.UUID) -> None:
    """Delete the conversation and its messages for good. Usage figures stay, without any content."""
    query = delete(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == owner_id)
    if (await session.scalar(query.returning(Conversation.id))) is None:
        raise NotFoundError("This conversation does not exist.")
    await session.commit()


async def save_exchange(
    session: AsyncSession,
    *,
    owner_id: uuid.UUID,
    conversation_id: uuid.UUID,
    is_new: bool,
    question: str,
    answer: str,
    answer_status: MessageStatus,
    model_name: str,
    request_id: uuid.UUID,
) -> uuid.UUID | None:
    """Store a question with its answer. Returns ``None`` if the conversation was deleted meanwhile."""
    if is_new:
        session.add(Conversation(id=conversation_id, user_id=owner_id, title=title_from(question)))
        await session.flush()
    # The row lock puts simultaneous exchanges in one conversation in order.
    query = select(Conversation).where(Conversation.id == conversation_id, Conversation.user_id == owner_id)
    conversation = await session.scalar(query.with_for_update())
    if conversation is None:
        return None
    last = await session.scalar(
        select(func.max(ConversationMessage.sequence)).where(
            ConversationMessage.conversation_id == conversation_id
        )
    )
    first = (last or 0) + 1
    reply = ConversationMessage(
        id=uuid.uuid4(),
        conversation_id=conversation_id,
        sequence=first + 1,
        author=MessageAuthor.ASSISTANT,
        content=answer,
        status=answer_status,
        model_name=model_name,
        request_id=request_id,
    )
    session.add_all(
        [
            ConversationMessage(
                conversation_id=conversation_id, sequence=first, author=MessageAuthor.USER, content=question
            ),
            reply,
        ]
    )
    conversation.updated_at = func.now()
    await session.execute(
        update(UsageRecord)
        .where(UsageRecord.request_id == request_id)
        .values(conversation_id=conversation_id)
    )
    await session.commit()
    return reply.id

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import ForeignKey, Index, Integer, LargeBinary, String, Text, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedMixin, TimestampMixin, UuidMixin
from app.models.enums import MessageAuthor, MessageStatus, TaskType
from app.models.types import enum_column


class Conversation(UuidMixin, TimestampMixin, Base):
    """Private to its owner. Administrators have no endpoint that reads conversations."""

    __tablename__ = "conversations"
    __table_args__ = (Index("ix_conversations_user_id_updated_at", "user_id", "updated_at"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(120))
    summary: Mapped[str | None] = mapped_column(Text)
    """Notes that stand in for the oldest messages when a request is sent to a model."""
    summary_through: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    """The ``sequence`` of the last message that the notes cover."""


class ConversationMessage(UuidMixin, CreatedMixin, Base):
    __tablename__ = "conversation_messages"
    __table_args__ = (UniqueConstraint("conversation_id", "sequence"),)

    conversation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"))
    sequence: Mapped[int] = mapped_column(Integer)
    author: Mapped[MessageAuthor] = enum_column(MessageAuthor)
    content: Mapped[str] = mapped_column(Text)
    status: Mapped[MessageStatus] = enum_column(MessageStatus, default=MessageStatus.COMPLETE)
    task_type: Mapped[TaskType | None] = enum_column(TaskType, nullable=True)
    details: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    """``AskDetails`` of a question: the action, its options and the text it was about."""
    code_checks: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))
    """``CodeCheck`` for each code block of an answer to a CODING question."""
    model_name: Mapped[str | None] = mapped_column(String(120))
    request_id: Mapped[uuid.UUID | None]
    """Matches ``usage_records.request_id`` for answers."""


class MessageImage(UuidMixin, CreatedMixin, Base):
    """An image its owner has chosen to keep. Others are never written to disk."""

    __tablename__ = "message_images"

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    message_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("conversation_messages.id", ondelete="CASCADE"), index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    media_type: Mapped[str] = mapped_column(String(40))
    width: Mapped[int] = mapped_column(Integer)
    height: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    expires_at: Mapped[datetime] = mapped_column(index=True)

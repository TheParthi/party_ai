import uuid

from sqlalchemy import ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base, CreatedMixin, TimestampMixin, UuidMixin
from app.models.enums import MessageAuthor, MessageStatus
from app.models.types import enum_column


class Conversation(UuidMixin, TimestampMixin, Base):
    """Private to its owner. Administrators have no endpoint that reads conversations."""

    __tablename__ = "conversations"
    __table_args__ = (Index("ix_conversations_user_id_updated_at", "user_id", "updated_at"),)

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    title: Mapped[str] = mapped_column(String(120))


class ConversationMessage(UuidMixin, CreatedMixin, Base):
    __tablename__ = "conversation_messages"
    __table_args__ = (UniqueConstraint("conversation_id", "sequence"),)

    conversation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"))
    sequence: Mapped[int] = mapped_column(Integer)
    author: Mapped[MessageAuthor] = enum_column(MessageAuthor)
    content: Mapped[str] = mapped_column(Text)
    status: Mapped[MessageStatus] = enum_column(MessageStatus, default=MessageStatus.COMPLETE)
    model_name: Mapped[str | None] = mapped_column(String(120))
    request_id: Mapped[uuid.UUID | None]
    """Matches ``usage_records.request_id`` for answers."""

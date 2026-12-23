"""A user's own conversations. Someone else's conversation answers 404, also to administrators."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentPrincipal, DbDep
from app.schemas.answers import (
    ConversationCreate,
    ConversationDetail,
    ConversationOut,
    ConversationUpdate,
    MessageOut,
)
from app.schemas.common import Page
from app.services import conversations, images

router = APIRouter(prefix="/conversations", tags=["conversations"])


@router.post("", status_code=201)
async def create(body: ConversationCreate, principal: CurrentPrincipal, db: DbDep) -> ConversationOut:
    """Start an empty conversation. Asking a question without one also creates it."""
    return ConversationOut.model_validate(await conversations.create(db, principal.user.id, body.title))


@router.get("")
async def list_conversations(
    principal: CurrentPrincipal,
    db: DbDep,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
    search: Annotated[str, Query(max_length=200, description="Found in titles or messages")] = "",
) -> Page[ConversationOut]:
    items, total = await conversations.list_for(db, principal.user.id, limit, offset, search.strip())
    return Page(
        items=[ConversationOut.model_validate(c) for c in items], total=total, limit=limit, offset=offset
    )


@router.get("/{conversation_id}")
async def get_conversation(
    conversation_id: uuid.UUID,
    principal: CurrentPrincipal,
    db: DbDep,
    limit: Annotated[int, Query(ge=1, le=200, description="How many of the newest messages")] = 50,
    offset: Annotated[int, Query(ge=0, description="How many of the newest messages to skip")] = 0,
) -> ConversationDetail:
    conversation = await conversations.get(db, principal.user.id, conversation_id)
    found, total = await conversations.messages(db, conversation_id, limit, offset)
    messages = [MessageOut.model_validate(m) for m in found]
    await images.mark_kept(
        db, principal.user.id, [image for m in messages if m.details for image in m.details.images]
    )
    return ConversationDetail(
        **ConversationOut.model_validate(conversation).model_dump(),
        messages=messages,
        total_messages=total,
    )


@router.patch("/{conversation_id}")
async def rename_conversation(
    conversation_id: uuid.UUID, body: ConversationUpdate, principal: CurrentPrincipal, db: DbDep
) -> ConversationOut:
    renamed = await conversations.rename(db, principal.user.id, conversation_id, body.title)
    return ConversationOut.model_validate(renamed)


@router.delete("", status_code=204)
async def delete_all_conversations(principal: CurrentPrincipal, db: DbDep) -> None:
    """Delete all of one's own conversations and their messages for good."""
    await conversations.remove_all(db, principal.user.id)


@router.delete("/{conversation_id}", status_code=204)
async def delete_conversation(conversation_id: uuid.UUID, principal: CurrentPrincipal, db: DbDep) -> None:
    await conversations.remove(db, principal.user.id, conversation_id)

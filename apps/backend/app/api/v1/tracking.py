"""Tracking of the API keys. The keys themselves can never be read."""

import uuid

from fastapi import APIRouter

from app.api.deps import AdminPrincipal, DbDep, ProvidersDep
from app.schemas.tracking import CreditInput, KeyOverview
from app.services import tracking

router = APIRouter(prefix="/tracking", tags=["tracking"])


@router.get("/keys")
async def track_keys(_: AdminPrincipal, db: DbDep, providers: ProvidersDep) -> KeyOverview:
    """Calls, tokens, cost, people and what is left, for every active key."""
    return await tracking.overview(db, providers.registry)


@router.put("/keys/{provider_id}/credit")
async def set_credit(
    provider_id: uuid.UUID, body: CreditInput, principal: AdminPrincipal, db: DbDep, providers: ProvidersDep
) -> KeyOverview:
    """Say how much money is at the provider now. Spending is taken from it."""
    await tracking.set_credit(db, principal.actor, provider_id, body)
    return await tracking.overview(db, providers.registry)

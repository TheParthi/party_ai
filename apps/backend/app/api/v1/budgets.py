from fastapi import APIRouter

from app.api.deps import AdminPrincipal, DbDep
from app.schemas.usage import BudgetsInput, BudgetsOut
from app.services import budgets

router = APIRouter(prefix="/budgets", tags=["budgets"])


@router.get("")
async def get_budgets(_: AdminPrincipal, db: DbDep) -> BudgetsOut:
    return await budgets.describe(db)


@router.put("")
async def replace_budgets(body: BudgetsInput, principal: AdminPrincipal, db: DbDep) -> BudgetsOut:
    """Replace all budgets. New limits apply to the next request."""
    await budgets.replace_limits(db, principal.actor, principal.user.id, body.limits)
    return await budgets.describe(db)

"""Health, status and version."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.api.deps import AdminPrincipal, DbDep, SettingsDep
from app.core.config import APP_VERSION, Environment
from app.db.session import database_is_available
from app.services import flags

root_router = APIRouter(tags=["system"])
router = APIRouter(tags=["system"])


class Liveness(BaseModel):
    status: Literal["ok"] = "ok"


class Health(BaseModel):
    status: Literal["ok", "degraded"]
    application: Literal["ok"] = "ok"
    database: Literal["ok", "unavailable"]


class Version(BaseModel):
    name: str = "QuickAssist AI"
    version: str = APP_VERSION
    api_version: str = "v1"


class AiSwitch(BaseModel):
    enabled: bool


class SystemStatus(BaseModel):
    environment: Environment
    version: str = APP_VERSION
    database: Literal["ok"] = "ok"
    schema_revision: str
    credential_encryption: Literal["configured", "missing"]
    ai_enabled: bool


def get_engine(request: Request) -> AsyncEngine:
    engine: AsyncEngine = request.app.state.engine
    return engine


@root_router.get("/health", summary="Is the application process running?")
async def liveness() -> Liveness:
    """Does not touch the database, so a database outage never restarts healthy processes."""
    return Liveness()


@router.get("/health", summary="Can the application serve requests?", responses={503: {"model": Health}})
async def readiness(response: Response, engine: Annotated[AsyncEngine, Depends(get_engine)]) -> Health:
    if await database_is_available(engine):
        return Health(status="ok", database="ok")
    response.status_code = 503
    return Health(status="degraded", database="unavailable")


@router.get("/system/version")
async def version() -> Version:
    return Version()


async def _switch_ai(principal: AdminPrincipal, db: DbDep, enabled: bool) -> AiSwitch:
    await flags.set_ai_enabled(db, principal.actor, principal.user.id, enabled)
    return AiSwitch(enabled=enabled)


@router.post("/system/ai/disable")
async def disable_ai(principal: AdminPrincipal, db: DbDep) -> AiSwitch:
    """The kill switch. New AI requests are refused at once; answers in progress finish."""
    return await _switch_ai(principal, db, False)


@router.post("/system/ai/enable")
async def enable_ai(principal: AdminPrincipal, db: DbDep) -> AiSwitch:
    return await _switch_ai(principal, db, True)


@router.get("/system/status")
async def status(_: AdminPrincipal, db: DbDep, settings: SettingsDep) -> SystemStatus:
    """Administrators only: it describes the deployment."""
    revision = await db.scalar(text("SELECT version_num FROM alembic_version"))
    has_key = bool(settings.credential_encryption_keys.get_secret_value())
    return SystemStatus(
        environment=settings.environment,
        schema_revision=str(revision),
        credential_encryption="configured" if has_key else "missing",
        ai_enabled=await flags.ai_is_enabled(db),
    )

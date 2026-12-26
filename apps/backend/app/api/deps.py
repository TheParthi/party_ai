"""Request dependencies: database, identity and permissions."""

from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.orchestrator import Orchestrator
from app.core.config import Settings
from app.core.errors import ForbiddenError, UnauthenticatedError
from app.core.security import read_access_token
from app.db.session import SessionFactory
from app.models import User, UserSession
from app.models.enums import Product, RoleName
from app.services import auth
from app.services.access import product_of
from app.services.audit import Actor
from app.services.google import Google
from app.services.mail import Mail
from app.services.payments import Payments
from app.services.providers import ProviderService

_bearer = HTTPBearer(auto_error=False, description="Access token from POST /auth/login")


def get_app_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def get_sessions(request: Request) -> SessionFactory:
    sessions: SessionFactory = request.app.state.sessions
    return sessions


def get_provider_service(request: Request) -> ProviderService:
    service: ProviderService = request.app.state.providers
    return service


def get_orchestrator(request: Request) -> Orchestrator:
    orchestrator: Orchestrator = request.app.state.orchestrator
    return orchestrator


def get_payments(request: Request) -> Payments:
    payments: Payments = request.app.state.payments
    return payments


def get_mail(request: Request) -> Mail:
    mail: Mail = request.app.state.mail
    return mail


def get_google(request: Request) -> Google:
    google: Google = request.app.state.google
    return google


GoogleDep = Annotated[Google, Depends(get_google)]
MailDep = Annotated[Mail, Depends(get_mail)]
PaymentsDep = Annotated[Payments, Depends(get_payments)]
ProvidersDep = Annotated[ProviderService, Depends(get_provider_service)]
OrchestratorDep = Annotated[Orchestrator, Depends(get_orchestrator)]
SettingsDep = Annotated[Settings, Depends(get_app_settings)]
SessionsDep = Annotated[SessionFactory, Depends(get_sessions)]


async def get_db(sessions: SessionsDep) -> AsyncIterator[AsyncSession]:
    async with sessions() as session:
        yield session


DbDep = Annotated[AsyncSession, Depends(get_db)]


def get_anonymous_actor(request: Request) -> Actor:
    # client.host already reflects trusted proxy headers when uvicorn is configured for them.
    return Actor(
        ip_address=request.client.host[:45] if request.client else None,
        user_agent=request.headers.get("user-agent", "")[:255] or None,
    )


ActorDep = Annotated[Actor, Depends(get_anonymous_actor)]
BearerDep = Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]


@dataclass(frozen=True)
class Principal:
    user: User
    session: UserSession
    actor: Actor

    @property
    def product(self) -> Product:
        """Taken from how the person signed in, so a request cannot claim another one."""
        return product_of(self.session.client)


async def get_principal(db: DbDep, settings: SettingsDep, actor: ActorDep, bearer: BearerDep) -> Principal:
    if bearer is None:
        raise UnauthenticatedError("Sign in to continue.")
    user, user_session = await auth.authenticate(db, read_access_token(settings, bearer.credentials))
    return Principal(user, user_session, Actor(user, actor.ip_address, actor.user_agent))


CurrentPrincipal = Annotated[Principal, Depends(get_principal)]


async def require_admin(principal: CurrentPrincipal) -> Principal:
    """Roles come from the database on every request, never from the token or the client."""
    if not principal.user.is_admin:
        raise ForbiddenError("You need an administrator account to do this.")
    return principal


async def require_super_admin(principal: CurrentPrincipal) -> Principal:
    if principal.user.role is not RoleName.SUPER_ADMIN:
        raise ForbiddenError("Only a super administrator can do this.")
    return principal


AdminPrincipal = Annotated[Principal, Depends(require_admin)]
SuperAdminPrincipal = Annotated[Principal, Depends(require_super_admin)]

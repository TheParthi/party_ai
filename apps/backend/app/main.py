"""Application factory."""

import asyncio
import logging
import re
import ssl
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from functools import lru_cache

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.datastructures import Headers
from starlette.types import Scope

from app.ai.orchestrator import Orchestrator
from app.ai.registry import default_registry
from app.ai.streaming import wait_for_unfinished_work
from app.api.v1 import system
from app.api.v1.router import api_router
from app.core.config import APP_VERSION, Settings, get_settings
from app.core.crypto import CredentialCipher
from app.core.errors import AppError, ErrorResponse, UnauthenticatedError, register_error_handlers
from app.core.logging import configure_logging
from app.core.middleware import BodySizeLimitMiddleware, RequestContextMiddleware
from app.core.security import read_access_token
from app.db.session import SessionFactory, create_engine, create_session_factory, database_is_available
from app.services import audit, auth, browser_sign_in, conversations, images
from app.services.google import Google
from app.services.mail import Mail
from app.services.payments import Payments
from app.services.providers import ProviderService
from app.services.settings import RuntimeSettings
from app.speech.engine import SpeechEngine
from app.speech.sessions import SpeechService

logger = logging.getLogger(__name__)


@lru_cache
def tls_context() -> ssl.SSLContext:
    """Loading the certificate store takes over half a second, so do it once per process."""
    return httpx.create_ssl_context()


_TAKES_FILES = re.compile(r"/api/v1/(answer/image|assistant/resume|conversations/[^/]+/regenerate)")


def body_limits(settings: Settings) -> Callable[[Scope], tuple[int, AppError | None]]:
    """Bodies are read before a request is authenticated, so only a valid token opens the larger limit.

    A picture with an expired token is refused for the token, not for its size: a client then renews it and
    tries again.
    """

    def limit_for(scope: Scope) -> tuple[int, AppError | None]:
        if not _TAKES_FILES.fullmatch(scope["path"]):
            return settings.max_request_bytes, None
        kind, _, token = Headers(scope=scope).get("authorization", "").partition(" ")
        try:
            read_access_token(settings, token if kind.lower() == "bearer" else "")
        except UnauthenticatedError as error:
            return settings.max_request_bytes, error
        return settings.max_image_request_bytes, None

    return limit_for


async def remove_expired(sessions: SessionFactory) -> None:
    """Every hour, so nothing outlives the time its owner was told."""
    while True:
        try:
            async with sessions() as session:
                await images.remove_expired(session)
                await conversations.remove_expired(session, await RuntimeSettings.load(session))
                await auth.remove_ended_sessions(session)
                await browser_sign_in.remove_old(session)
                await audit.forget_strangers(session)
        except Exception:
            logger.exception("expired_data_not_removed")
        await asyncio.sleep(3600)


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()
    configure_logging(settings.log_level, settings.log_format)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        available = await database_is_available(app.state.engine)
        logger.info(
            "startup",
            extra={
                "environment": settings.environment,
                "version": APP_VERSION,
                "database_available": available,
            },
        )
        cleaning = asyncio.create_task(remove_expired(app.state.sessions))
        watching = asyncio.create_task(app.state.payments.watch())
        yield
        cleaning.cancel()
        watching.cancel()
        app.state.speech.stop()
        await app.state.orchestrator.stop_background_work()
        await wait_for_unfinished_work()
        await app.state.http.aclose()
        await app.state.engine.dispose()
        logger.info("shutdown")

    app = FastAPI(
        title="Party API",
        version=APP_VERSION,
        lifespan=lifespan,
        openapi_url="/api/v1/openapi.json" if settings.docs_enabled else None,
        docs_url="/api/v1/docs" if settings.docs_enabled else None,
        redoc_url=None,
        responses={"4XX": {"model": ErrorResponse}, "5XX": {"model": ErrorResponse}},
        separate_input_output_schemas=False,
    )
    app.state.settings = settings
    app.state.engine = create_engine(settings)
    app.state.sessions = create_session_factory(app.state.engine)
    # Redirects are not followed: a redirect could carry the provider key to another host.
    app.state.http = httpx.AsyncClient(
        verify=tls_context(),
        follow_redirects=False,
        limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
    )

    app.state.providers = ProviderService(
        settings, default_registry(), CredentialCipher.from_settings(settings), app.state.http
    )

    app.state.orchestrator = Orchestrator(app.state.sessions, app.state.providers)

    app.state.payments = Payments(settings, app.state.sessions)
    app.state.mail = Mail(settings)
    app.state.google = Google(settings, app.state.http)

    app.state.speech = SpeechService(SpeechEngine(settings), settings.speech_max_sessions)

    register_error_handlers(app)
    app.include_router(system.root_router)
    app.include_router(api_router)

    app.add_middleware(BodySizeLimitMiddleware, limit_for=body_limits(settings))
    if settings.cors_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
            allow_headers=["Authorization", "Content-Type", "X-CSRF-Token", "X-Request-ID"],
            expose_headers=["X-Request-ID", "Retry-After"],
        )
    app.add_middleware(RequestContextMiddleware)
    return app

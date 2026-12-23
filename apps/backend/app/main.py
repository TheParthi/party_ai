"""Application factory."""

import logging
import ssl
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from functools import lru_cache

import httpx
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.ai.orchestrator import Orchestrator
from app.ai.registry import default_registry
from app.ai.streaming import wait_for_unfinished_work
from app.api.v1 import system
from app.api.v1.router import api_router
from app.core.config import APP_VERSION, Settings, get_settings
from app.core.crypto import CredentialCipher
from app.core.errors import ErrorResponse, register_error_handlers
from app.core.logging import configure_logging
from app.core.middleware import BodySizeLimitMiddleware, RequestContextMiddleware
from app.db.session import create_engine, create_session_factory, database_is_available
from app.services.providers import ProviderService

logger = logging.getLogger(__name__)


@lru_cache
def tls_context() -> ssl.SSLContext:
    """Loading the certificate store takes over half a second, so do it once per process."""
    return httpx.create_ssl_context()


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
        yield
        await app.state.orchestrator.stop_background_work()
        await wait_for_unfinished_work()
        await app.state.http.aclose()
        await app.state.engine.dispose()
        logger.info("shutdown")

    app = FastAPI(
        title="QuickAssist AI API",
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

    register_error_handlers(app)
    app.include_router(system.root_router)
    app.include_router(api_router)

    app.add_middleware(BodySizeLimitMiddleware, max_bytes=settings.max_request_bytes)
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

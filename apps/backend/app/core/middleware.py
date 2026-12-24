"""Pure ASGI middleware, so streamed responses are never buffered."""

import logging
import re
import time
import uuid
from collections.abc import Callable

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import AppError, error_response
from app.core.logging import request_id_var

logger = logging.getLogger("app.request")
_REQUEST_ID = re.compile(r"[A-Za-z0-9._-]{8,64}")


class RequestContextMiddleware:
    """Assigns the request id, sets security headers, logs the outcome and catches unexpected errors."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        supplied = Headers(scope=scope).get("x-request-id", "")
        request_id = supplied if _REQUEST_ID.fullmatch(supplied) else uuid.uuid4().hex
        token = request_id_var.set(request_id)
        started = time.perf_counter()
        status = 0

        async def send_wrapper(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                headers = MutableHeaders(scope=message)
                headers["X-Request-ID"] = request_id
                headers["X-Content-Type-Options"] = "nosniff"
                headers["X-Frame-Options"] = "DENY"
                headers["Referrer-Policy"] = "no-referrer"
                headers.setdefault("Cache-Control", "no-store")
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        except Exception:
            logger.exception("unhandled_error", extra={"method": scope["method"], "path": scope["path"]})
            if status:
                raise  # the response has started; the server must drop the connection
            response = error_response(500, "internal_error", "Something went wrong on the server.")
            await response(scope, receive, send_wrapper)
        finally:
            logger.info(
                "request",
                extra={
                    "method": scope["method"],
                    "path": scope["path"],
                    "status": status,
                    "duration_ms": round((time.perf_counter() - started) * 1000),
                },
            )
            request_id_var.reset(token)


class BodySizeLimitMiddleware:
    """Rejects oversized bodies, including chunked ones that do not declare a length.

    ``limit_for`` gives the limit, and what is wrong when it is only small because of something else.
    """

    def __init__(self, app: ASGIApp, limit_for: Callable[[Scope], tuple[int, AppError | None]]) -> None:
        self.app = app
        self.limit_for = limit_for

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        max_bytes, reason = self.limit_for(scope)
        declared = Headers(scope=scope).get("content-length", "")
        too_large = (
            error_response(reason.status_code, reason.code, reason.message)
            if reason
            else error_response(413, "request_too_large", "The request body is too large.")
        )
        if declared.isdigit() and int(declared) > max_bytes:
            await too_large(scope, receive, send)
            return
        if declared.isdigit() or scope["method"] in {"GET", "HEAD", "OPTIONS"}:
            await self.app(scope, receive, send)
            return
        # No declared length: read up to the limit first, then replay to the application.
        messages: list[Message] = []
        received = 0
        while True:
            message = await receive()
            messages.append(message)
            received += len(message.get("body", b""))
            if received > max_bytes:
                await too_large(scope, receive, send)
                return
            if message["type"] == "http.disconnect" or not message.get("more_body", False):
                break

        async def replay() -> Message:
            return messages.pop(0) if messages else await receive()

        await self.app(scope, replay, send)

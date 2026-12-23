"""A configured platform with a scripted provider, for tests of the AI engine."""

import json
import uuid
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

import httpx
import respx
from fastapi import FastAPI
from sqlalchemy import select

from app.db.session import SessionFactory
from app.models import (
    AiModel,
    BudgetReservation,
    ModelRoute,
    ModelRouteTarget,
    Provider,
    ProviderCredential,
    UsageRecord,
)
from app.models.enums import ConnectionStatus, Currency, ModelAvailability, TaskType

PRIMARY = "https://primary.test/v1"
BACKUP = "https://backup.test/v1"
ASK = "/api/v1/answer/text"
STREAM = "/api/v1/answer/text/stream"
KEYS = {PRIMARY: "sk-test-primary-key-1111", BACKUP: "sk-test-backup-key-2222"}

Reply = httpx.Response | Exception | Callable[[httpx.Request], Any]


def answer(text: str = "Hello there.", tokens: tuple[int, int] | None = (100, 50)) -> httpx.Response:
    choice = {"message": {"role": "assistant", "content": text}, "finish_reason": "stop"}
    body: dict[str, Any] = {"choices": [choice]}
    if tokens:
        body["usage"] = {"prompt_tokens": tokens[0], "completion_tokens": tokens[1]}
    return httpx.Response(200, json=body)


def failure(status: int, code: str | None = None, **headers: str) -> httpx.Response:
    names = {name.replace("_", "-"): value for name, value in headers.items()}
    return httpx.Response(status, json={"error": {"code": code}}, headers=names)


class Events(httpx.AsyncByteStream):
    """A provider stream. Records whether the reader closed it."""

    def __init__(
        self, *pieces: str | Exception, tokens: tuple[int, int] | None = (100, 50), end: bool = True
    ):
        self.pieces, self.tokens, self.end = pieces, tokens, end
        self.sent = 0
        self.closed = False

    async def __aiter__(self) -> AsyncIterator[bytes]:
        for piece in self.pieces:
            if isinstance(piece, Exception):
                raise piece
            self.sent += 1
            yield self._event({"choices": [{"delta": {"content": piece}}]})
        if self.end:
            yield self._event({"choices": [{"delta": {}, "finish_reason": "stop"}]})
            if self.tokens:
                usage = {"prompt_tokens": self.tokens[0], "completion_tokens": self.tokens[1]}
                yield self._event({"choices": [], "usage": usage})
            yield b"data: [DONE]\n\n"

    async def aclose(self) -> None:
        self.closed = True

    @staticmethod
    def _event(body: dict[str, Any]) -> bytes:
        return f"data: {json.dumps(body)}\n\n".encode()

    def response(self) -> httpx.Response:
        return httpx.Response(200, stream=self, headers={"content-type": "text/event-stream"})


def parse_events(text: str) -> list[tuple[str, dict[str, Any]]]:
    events = []
    for block in text.strip().split("\n\n"):
        name, data = block.split("\n", 1)
        events.append((name.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return events


@dataclass
class Platform:
    app: FastAPI
    sessions: SessionFactory
    mock: respx.MockRouter
    models: dict[str, AiModel] = field(default_factory=dict)
    _known: set[uuid.UUID] = field(default_factory=set)

    def on(self, base_url: str, *replies: Reply) -> respx.Route:
        """Script the answers of one provider, in order. The last one repeats."""
        remaining = list(replies)

        async def reply(request: httpx.Request) -> httpx.Response:
            current = remaining.pop(0) if len(remaining) > 1 else remaining[0]
            if isinstance(current, Exception):
                raise current
            if callable(current):
                result: httpx.Response = await current(request)
                return result
            # A response object can be read once, so hand out a copy.
            if isinstance(current.stream, Events):
                return current
            return httpx.Response(current.status_code, headers=current.headers, content=current.content)

        return self.mock.post(f"{base_url}/chat/completions").mock(side_effect=reply)

    async def configure(self) -> None:
        """Two enabled providers with one model each: PRIMARY first, BACKUP as the fallback."""
        async with self.sessions.begin() as session:
            for name, url in (("Primary", PRIMARY), ("Backup", BACKUP)):
                provider = Provider(
                    name=name,
                    provider_type="openai_compatible",
                    base_url=url,
                    is_enabled=True,
                    connection_status=ConnectionStatus.HEALTHY,
                )
                session.add(provider)
                await session.flush()
                session.add(self.app.state.providers._seal(provider, KEYS[url], _nobody()))
                model = AiModel(
                    provider_id=provider.id,
                    model_identifier=f"{name.lower()}-model",
                    display_name=f"{name} model",
                    availability=ModelAvailability.AVAILABLE,
                    is_enabled=True,
                    # 100 input and 50 output tokens cost exactly INR 0.2.
                    input_price_per_million=Decimal(1000),
                    output_price_per_million=Decimal(2000),
                    price_currency=Currency.INR,
                    price_verified=True,
                )
                session.add(model)
                await session.flush()
                self.models[url] = model
            route = (
                await session.scalars(select(ModelRoute).where(ModelRoute.task_type == TaskType.GENERAL_TEXT))
            ).one()
            route.is_enabled = True
            session.add_all(
                ModelRouteTarget(route_id=route.id, model_id=self.models[url].id, priority=priority)
                for priority, url in enumerate((PRIMARY, BACKUP), start=1)
            )

    async def route(self, task: TaskType, *urls: str) -> None:
        """Switch another task type on, served by the given models in order."""
        async with self.sessions.begin() as session:
            route = (await session.scalars(select(ModelRoute).where(ModelRoute.task_type == task))).one()
            route.is_enabled = True
            session.add_all(
                ModelRouteTarget(route_id=route.id, model_id=self.models[url].id, priority=priority)
                for priority, url in enumerate(urls, start=1)
            )

    async def edit_model(self, url: str, **values: Any) -> None:
        async with self.sessions.begin() as session:
            model = await session.get_one(AiModel, self.models[url].id)
            for name, value in values.items():
                setattr(model, name, value)

    async def usage(self) -> list[UsageRecord]:
        async with self.sessions() as session:
            return list((await session.scalars(select(UsageRecord).order_by(UsageRecord.created_at))).all())

    async def last_usage(self) -> UsageRecord:
        """The one that was not there at the last call. Times can lie: Docker Desktop sets its clock back."""
        records = await self.usage()
        added = [record for record in records if record.id not in self._known]
        self._known.update(record.id for record in records)
        return (added or records)[-1]

    async def reservations(self) -> list[tuple[str, Decimal | None]]:
        async with self.sessions() as session:
            query = select(BudgetReservation).order_by(BudgetReservation.created_at)
            return [(r.status.value, r.committed_amount) for r in (await session.scalars(query)).all()]

    async def erase_keys(self) -> None:
        async with self.sessions.begin() as session:
            for credential in (await session.scalars(select(ProviderCredential))).all():
                credential.ciphertext = b"damaged"


def _nobody() -> Any:
    from app.services.audit import Actor

    return Actor()

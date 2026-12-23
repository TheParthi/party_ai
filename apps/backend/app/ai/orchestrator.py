"""Runs an AI request from start to finish.

    check the switch, message, conversation and route
      then for each target in priority order:
        build the prompt, reserve the worst-case cost, decrypt the key, call the provider
        retry temporary errors, then move to the fallback
      then record usage, settle the reservation and save the conversation

Complete and streamed answers share this one path. A complete answer is a stream with a single piece.
"""

import asyncio
import contextlib
import logging
import time
import uuid
from collections.abc import AsyncGenerator, AsyncIterator, Sequence
from dataclasses import dataclass, field
from datetime import timedelta
from decimal import Decimal

from app.ai.adapters.base import (
    ChatMessage,
    FinishReason,
    MessageRole,
    ProviderError,
    StreamChunk,
    TokenUsage,
)
from app.ai.budget import BudgetManager
from app.ai.context import Prompt, build_prompt, estimate_tokens
from app.ai.errors import (
    RETRYABLE_CODES,
    AiDisabledError,
    GenerationFailedError,
    MessageTooLongError,
    RejectedError,
    UnpricedModelError,
)
from app.ai.normalizer import AnswerBuilder
from app.ai.pricing import CostEstimator
from app.ai.retry import RetryManager
from app.ai.router import ModelRouter
from app.ai.streaming import StreamEvent, run_to_completion
from app.ai.types import RoutePlan, Target, TextRequest
from app.ai.usage import UsageDraft, UsageTracker
from app.ai.validator import check_message
from app.core.errors import AppError, InvalidInputError
from app.db.session import SessionFactory
from app.models.enums import Currency, ErrorCategory, MessageAuthor, MessageStatus, TokenSource, UsageStatus
from app.schemas.answers import Answer, Cost, StreamDelta, StreamDone, StreamError, StreamStart, TokenCounts
from app.services import conversations
from app.services.flags import ai_is_enabled
from app.services.providers import ProviderService
from app.services.settings import RuntimeSettings

logger = logging.getLogger("app.ai")

MAX_REQUEST_SECONDS = 300
"""Upper limit for one request with all its retries and fallbacks."""

_MALFORMED = (KeyError, TypeError, AttributeError, ValueError, IndexError)


def _unexpected_format(exc: Exception) -> ProviderError:
    """The provider answered with success but not in its documented format."""
    logger.error("provider_format_unexpected", extra={"error_type": type(exc).__name__})
    return ProviderError(ErrorCategory.UNKNOWN, provider_code="unexpected_format", may_be_billed=True)


@dataclass
class Run:
    """The state of one request."""

    request: TextRequest
    draft: UsageDraft
    conversation_id: uuid.UUID
    settings: RuntimeSettings = field(default_factory=RuntimeSettings)
    plan: RoutePlan | None = None
    question: str = ""
    history: Sequence[ChatMessage] = ()
    answer: AnswerBuilder = field(default_factory=AnswerBuilder)
    target: Target | None = None
    prompt: Prompt | None = None
    reserved: Decimal = Decimal(0)
    """Worst-case cost of the attempt in progress."""
    in_flight: bool = False
    """The provider has been called and has not finished."""
    message_id: uuid.UUID | None = None
    saved: bool = False
    started: float = field(default_factory=time.perf_counter)

    @property
    def costs(self) -> CostEstimator:
        return CostEstimator(self.settings)

    @property
    def elapsed_ms(self) -> int:
        return round((time.perf_counter() - self.started) * 1000)

    @property
    def seconds_left(self) -> float:
        return MAX_REQUEST_SECONDS - (time.perf_counter() - self.started)


class Orchestrator:
    def __init__(self, sessions: SessionFactory, providers: ProviderService) -> None:
        self._sessions = sessions
        self._providers = providers
        self._router = ModelRouter(providers.registry)
        self._budget = BudgetManager(sessions)
        self._usage = UsageTracker(sessions)

    # --- Public interface --------------------------------------------------------------------

    async def answer(self, request: TextRequest) -> Answer:
        """Return a complete answer or raise an ``AppError``."""
        run = self._new_run(request)
        async with contextlib.aclosing(self._execute(run)) as pieces:
            async for _ in pieces:
                pass
        return Answer(**self._meta(run).model_dump(), answer=run.answer.text)

    async def stream(self, request: TextRequest) -> tuple[StreamEvent, AsyncGenerator[StreamEvent]]:
        """Return the first event and the remaining ones.

        Waiting for the first event means that a refusal or a failure before any text still becomes an
        ordinary HTTP error with the right status code.
        """
        events = self._events(self._new_run(request))
        try:
            return await anext(events), events
        except BaseException:
            await run_to_completion(events.aclose())
            raise

    async def _events(self, run: Run) -> AsyncGenerator[StreamEvent]:
        begun = False
        try:
            async with contextlib.aclosing(self._execute(run)) as pieces:
                async for text in pieces:
                    if not begun:
                        begun = True
                        yield self._start(run)
                    yield StreamDelta(text=text)
        except AppError as exc:
            if not begun:
                raise
            yield StreamError(
                code=exc.code,
                message=exc.message,
                request_id=run.draft.request_id,
                retryable=exc.code in RETRYABLE_CODES,
            )
            return
        yield StreamDone(**self._meta(run).model_dump())

    # --- The lifecycle -----------------------------------------------------------------------

    @staticmethod
    def _new_run(request: TextRequest) -> Run:
        draft = UsageDraft(
            request_id=uuid.uuid4(),
            user_id=request.user_id,
            task_type=request.task_type,
            streamed=request.streamed,
        )
        return Run(request, draft, conversation_id=request.conversation_id or uuid.uuid4())

    async def _execute(self, run: Run) -> AsyncGenerator[str]:
        """Yield the answer's text. However this ends, usage is recorded and the reservation settled."""
        status, error = UsageStatus.FAILED, "INTERNAL_ERROR"
        try:
            plan = await self._prepare(run)
            async with contextlib.aclosing(self._attempt_targets(run, plan)) as pieces:
                async for text in pieces:
                    yield text
            status, error = UsageStatus.SUCCESS, ""
        except RejectedError as exc:
            # After a provider has been called, running out of budget is a failure of a started request.
            status = UsageStatus.FAILED if run.draft.attempts else UsageStatus.REJECTED
            error = exc.code.upper()
            raise
        except GenerationFailedError as exc:
            error = exc.category.value
            raise
        except AppError as exc:
            status, error = UsageStatus.REJECTED, exc.code.upper()
            raise
        except (asyncio.CancelledError, GeneratorExit):
            status, error = UsageStatus.CANCELLED, "CLIENT_DISCONNECTED"
            raise
        finally:
            await run_to_completion(self._finish(run, status, error or None))

    async def _prepare(self, run: Run) -> RoutePlan:
        request = run.request
        async with self._sessions() as session:
            run.settings = await RuntimeSettings.load(session)
            if not await ai_is_enabled(session):
                raise AiDisabledError
            run.question = request.message
            if request.conversation_id is not None:
                await conversations.get(session, request.user_id, request.conversation_id)
                extra = 2 if request.replace_last else 0
                stored, _ = await conversations.messages(
                    session,
                    request.conversation_id,
                    limit=run.settings.max_history_messages + extra,
                    offset=0,
                )
                if request.replace_last:
                    if len(stored) < 2:
                        raise InvalidInputError("This conversation has no answer to replace.")
                    run.question = stored[-2].content
                    stored = stored[:-2]
                roles = {MessageAuthor.USER: MessageRole.USER, MessageAuthor.ASSISTANT: MessageRole.ASSISTANT}
                run.history = [ChatMessage(roles[m.author], m.content) for m in stored]
            check_message(run.question, run.settings)
            run.plan = await self._router.plan(
                session, request.task_type, request.required_capabilities, run.settings
            )
        return run.plan

    async def _attempt_targets(self, run: Run, plan: RoutePlan) -> AsyncGenerator[str]:
        retries = RetryManager(plan.max_retries)
        failed_providers: set[uuid.UUID] = set()
        last_error: ProviderError | None = None
        price_missing = False
        for target in plan.targets:
            if target.provider_id in failed_providers:
                continue
            prompt = build_prompt(target, run.settings, run.history, run.question)
            if prompt is None:
                continue
            run.target, run.prompt = target, prompt
            most = TokenUsage(prompt.input_tokens, prompt.request.max_output_tokens)
            try:
                run.reserved = run.costs.worst_case(target.prices, most)
            except UnpricedModelError:
                price_missing = True
                continue
            await self._budget.reserve(
                run.draft.request_id,
                run.request.user_id,
                run.draft.ledger.charge + run.reserved,
                run.settings,
                timedelta(seconds=MAX_REQUEST_SECONDS + 60),
            )
            error: ProviderError | None = None
            for retry in range(plan.max_retries + 1):
                try:
                    async with contextlib.aclosing(self._call(run, target, prompt, plan)) as pieces:
                        async for text in pieces:
                            yield text
                    return
                except ProviderError as exc:
                    error = last_error = exc
                if run.answer.parts:
                    raise GenerationFailedError(error)  # text was already sent; do not start over
                delay = retries.delay_before_retry(error, retry)
                if delay is None or delay >= run.seconds_left:
                    break
                await asyncio.sleep(delay)
            if error is None or not retries.may_fall_back(error) or run.seconds_left <= 1:
                break
            if retries.affects_whole_provider(error):
                failed_providers.add(target.provider_id)
        if last_error is None:
            raise UnpricedModelError if price_missing else MessageTooLongError
        raise GenerationFailedError(last_error)

    async def _call(self, run: Run, target: Target, prompt: Prompt, plan: RoutePlan) -> AsyncGenerator[str]:
        """One call to one provider, noted in the attempts whatever happens."""
        run.answer = answer = AnswerBuilder()
        started = time.perf_counter()
        error: ProviderError | None = None
        outcome: str | None = "INTERRUPTED"
        run.in_flight = True
        try:
            async with contextlib.aclosing(self._chunks(run, target, prompt, plan)) as chunks:
                async for chunk in chunks:
                    answer.add(chunk)
                    if chunk.text:
                        yield chunk.text
            if answer.finish_reason is None:
                raise ProviderError(ErrorCategory.NETWORK, may_be_billed=True)  # the stream broke off
            if not answer.parts:
                blocked = answer.finish_reason is FinishReason.CONTENT_FILTER
                raise ProviderError(
                    ErrorCategory.CONTENT_BLOCKED if blocked else ErrorCategory.UNKNOWN,
                    provider_code="empty_answer",
                    may_be_billed=True,
                    usage=answer.usage,
                )
            run.in_flight = False
            outcome = None
        except ProviderError as exc:
            error, outcome = exc, exc.category.value
            run.in_flight = False
            self._charge_failure(run, target, exc)
            raise
        finally:
            run.draft.attempts.append(
                {
                    "provider_id": str(target.provider_id),
                    "provider": target.provider_name,
                    "model": target.model_identifier,
                    "priority": target.priority,
                    "error": outcome,
                    "provider_code": error.provider_code if error else None,
                    "http_status": error.http_status if error else None,
                    "latency_ms": round((time.perf_counter() - started) * 1000),
                }
            )
            if error:
                logger.warning(
                    "provider_call_failed",
                    extra={"ai_request_id": str(run.draft.request_id), **run.draft.attempts[-1]},
                )

    async def _chunks(
        self, run: Run, target: Target, prompt: Prompt, plan: RoutePlan
    ) -> AsyncGenerator[StreamChunk]:
        """Call the adapter with a time limit on every wait."""
        limit = min(plan.timeout_seconds, max(run.seconds_left, 0.1))
        try:
            adapter = self._providers.adapter_for(target.provider_type)
            api_key = self._providers.open_credential(target.credential)
            context = await self._providers.context_for(target.provider_type, target.base_url, api_key, limit)
        except AppError as exc:
            # An unreadable key or a refused address is this provider's problem, so a fallback may answer.
            raise ProviderError(ErrorCategory.INVALID_CREDENTIAL, provider_code=exc.code) from None
        if not run.request.streamed:
            try:
                async with asyncio.timeout(limit):
                    result = await adapter.generate(context, prompt.request)
            except TimeoutError:
                raise ProviderError(ErrorCategory.TIMEOUT, may_be_billed=True) from None
            except _MALFORMED as exc:
                raise _unexpected_format(exc) from None
            yield StreamChunk(result.text, result.finish_reason, result.usage)
            return
        chunks: AsyncIterator[StreamChunk] = adapter.stream(context, prompt.request)
        try:
            while True:
                try:
                    async with asyncio.timeout(min(plan.timeout_seconds, max(run.seconds_left, 0.1))):
                        chunk = await anext(chunks)
                except StopAsyncIteration:
                    return
                except TimeoutError:
                    raise ProviderError(ErrorCategory.TIMEOUT, may_be_billed=True) from None
                except _MALFORMED as exc:
                    raise _unexpected_format(exc) from None
                yield chunk
        finally:
            if isinstance(chunks, AsyncGenerator):
                await chunks.aclose()

    # --- Accounting --------------------------------------------------------------------------

    @staticmethod
    def _charge_failure(run: Run, target: Target, error: ProviderError) -> None:
        if error.usage is not None:
            run.draft.ledger.add_usage(run.costs, target, error.usage, TokenSource.PROVIDER)
        elif error.may_be_billed:
            run.draft.ledger.add_unknown(run.reserved)

    def _charge_answer(self, run: Run, target: Target, prompt: Prompt) -> None:
        """Use the provider's token counts, or estimate them from the text and say so."""
        usage, source = run.answer.usage, TokenSource.PROVIDER
        if usage is None:
            usage = TokenUsage(prompt.input_tokens, estimate_tokens(run.answer.text))
            source = TokenSource.ESTIMATED
        run.draft.tokens, run.draft.token_source = usage, source
        run.draft.ledger.add_usage(run.costs, target, usage, source)

    async def _finish(self, run: Run, status: UsageStatus, error: str | None) -> None:
        draft, target, prompt = run.draft, run.target, run.prompt
        draft.status, draft.error, draft.target = status, error, target
        if target and prompt:
            if status is UsageStatus.SUCCESS:
                self._charge_answer(run, target, prompt)
            elif run.in_flight:
                # Interrupted. The provider may have written more than we saw, so count the whole reserve.
                before = draft.ledger.charge
                if run.answer.parts:
                    self._charge_answer(run, target, prompt)
                    draft.ledger.charge = before
                draft.ledger.add_unknown(run.reserved)
        latency = run.elapsed_ms
        logger.info(
            "ai_request",
            extra={
                "ai_request_id": str(draft.request_id),
                "status": status.value,
                "error": error,
                "provider": target.provider_name if target else None,
                "model": target.model_identifier if target else None,
                "used_fallback": bool(target and target.is_fallback),
                "attempts": len(draft.attempts),
                "latency_ms": latency,
            },
        )
        try:
            await self._usage.record(draft, latency)
        except Exception:
            # The unsettled reservation keeps counting against the budget, so money is never lost track of.
            logger.exception("usage_record_failed", extra={"ai_request_id": str(draft.request_id)})
            raise
        if target and run.answer.parts and status in {UsageStatus.SUCCESS, UsageStatus.CANCELLED}:
            try:
                await self._save_conversation(run, target, complete=status is UsageStatus.SUCCESS)
            except Exception:
                # The answer exists and is paid for, so deliver it. Its conversation_id will be null.
                logger.exception("conversation_save_failed", extra={"ai_request_id": str(draft.request_id)})

    async def _save_conversation(self, run: Run, target: Target, *, complete: bool) -> None:
        async with self._sessions() as session:
            run.message_id = await conversations.save_exchange(
                session,
                owner_id=run.request.user_id,
                conversation_id=run.conversation_id,
                is_new=run.request.conversation_id is None,
                question=run.question,
                answer=run.answer.text,
                answer_status=MessageStatus.COMPLETE if complete else MessageStatus.INCOMPLETE,
                model_name=target.model_name,
                request_id=run.draft.request_id,
                replace_last=run.request.replace_last,
            )
        run.saved = run.message_id is not None

    # --- Presentation ------------------------------------------------------------------------

    @staticmethod
    def _start(run: Run) -> StreamStart:
        assert run.target is not None  # noqa: S101  (text has arrived, so a target was called)
        return StreamStart(
            request_id=run.draft.request_id,
            conversation_id=run.conversation_id,
            provider=run.target.provider_name,
            model=run.target.model_name,
            used_fallback=run.target.is_fallback,
        )

    @staticmethod
    def _meta(run: Run) -> StreamDone:
        target, draft = run.target, run.draft
        assert target is not None  # noqa: S101
        tokens = draft.tokens
        return StreamDone(
            request_id=draft.request_id,
            conversation_id=run.conversation_id if run.saved else None,
            message_id=run.message_id,
            provider=target.provider_name,
            model=target.model_name,
            used_fallback=target.is_fallback,
            finish_reason=run.answer.finish_reason or FinishReason.OTHER,
            tokens=TokenCounts(
                input=tokens.input_tokens if tokens else None,
                output=tokens.output_tokens if tokens else None,
                total=tokens.total_tokens if tokens else None,
                source=draft.token_source,
            ),
            cost=Cost(amount=draft.ledger.cost, currency=Currency.INR, status=draft.ledger.status),
            latency_ms=run.elapsed_ms,
        )

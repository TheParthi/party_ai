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
from dataclasses import dataclass, field, replace
from datetime import timedelta
from decimal import Decimal

from sqlalchemy.ext.asyncio import AsyncSession

from app.ai.adapters.base import (
    FinishReason,
    MessageRole,
    ProviderContext,
    ProviderError,
    StreamChunk,
    TokenUsage,
)
from app.ai.budget import BudgetManager
from app.ai.code_check import check_answer, overall
from app.ai.context import HistoryMessage, Prompt, build_prompt, estimate_tokens
from app.ai.errors import (
    RETRYABLE_CODES,
    AiDisabledError,
    GenerationFailedError,
    ImageNeededError,
    MessageTooLongError,
    RejectedError,
    UnpricedModelError,
)
from app.ai.normalizer import AnswerBuilder
from app.ai.pricing import CostEstimator
from app.ai.prompts import HISTORY_CATEGORY, Ask, Brief, Turn, request_line, write_brief
from app.ai.retry import BusyModel, RestingModels, RetryManager
from app.ai.router import ModelRouter
from app.ai.streaming import StreamEvent, run_to_completion
from app.ai.types import AiRequest, RoutePlan, Target
from app.ai.usage import UsageDraft, UsageTracker
from app.ai.validator import check_ask
from app.core.errors import AppError, InvalidInputError, NotFoundError
from app.db.session import SessionFactory
from app.models import ConversationMessage
from app.models.enums import (
    Capability,
    Currency,
    ErrorCategory,
    MessageAuthor,
    MessageStatus,
    TaskType,
    TokenSource,
    UsageStatus,
)
from app.schemas.answers import (
    Answer,
    Cost,
    ImageInput,
    StreamDelta,
    StreamDone,
    StreamError,
    StreamStart,
    TokenCounts,
)
from app.schemas.asks import AskDetails, CodeCheck, ResponseStyle, Source, SourceKind, TextAction
from app.services import conversations, images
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


def _stored_ask(message: ConversationMessage) -> Ask:
    """The question as it was asked. Messages from before version 0.6 have no details."""
    details = AskDetails.model_validate(message.details or {"action": TextAction.ASK})
    words = message.content if details.action == TextAction.ASK else details.note
    return Ask(message.task_type or TaskType.GENERAL_TEXT, words, details)


def _history_message(message: ConversationMessage) -> HistoryMessage:
    if message.author is MessageAuthor.ASSISTANT:
        return HistoryMessage(MessageRole.ASSISTANT, Turn(message.content))
    ask = _stored_ask(message)
    turn = write_brief(ask).turn
    if ask.details.images:
        turn = replace(
            turn, text=f"{turn.text}\n\n(An image was attached here. It is not included any more.)"
        )
    return HistoryMessage(MessageRole.USER, turn)


@dataclass
class Run:
    """The state of one request."""

    request: AiRequest
    draft: UsageDraft
    conversation_id: uuid.UUID
    settings: RuntimeSettings = field(default_factory=RuntimeSettings)
    plan: RoutePlan | None = None
    ask: Ask | None = None
    brief: Brief | None = None
    history: Sequence[HistoryMessage] = ()
    summary: str = ""
    answer: AnswerBuilder = field(default_factory=AnswerBuilder)
    target: Target | None = None
    prompt: Prompt | None = None
    reserved: Decimal = Decimal(0)
    """Worst-case cost of the attempt in progress."""
    in_flight: bool = False
    """The provider has been called and has not finished."""
    code_checks: list[CodeCheck] = field(default_factory=list)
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
        self._resting = RestingModels()
        self._background: dict[uuid.UUID, asyncio.Task[None]] = {}
        """Conversations whose history is being shortened."""

    # --- Public interface --------------------------------------------------------------------

    async def answer(self, request: AiRequest) -> Answer:
        """Return a complete answer or raise an ``AppError``."""
        run = self._new_run(request)
        async with contextlib.aclosing(self._execute(run)) as pieces:
            async for _ in pieces:
                pass
        self._shorten_history_later(run)
        return Answer(**self._meta(run).model_dump(), answer=run.answer.text)

    async def stream(self, request: AiRequest) -> tuple[StreamEvent, AsyncGenerator[StreamEvent]]:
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
        self._shorten_history_later(run)
        yield StreamDone(**self._meta(run).model_dump())

    # --- The lifecycle -----------------------------------------------------------------------

    @staticmethod
    def _new_run(request: AiRequest) -> Run:
        draft = UsageDraft(
            request_id=uuid.uuid4(),
            user_id=request.user_id,
            task_type=request.ask.task_type if request.ask else TaskType.GENERAL_TEXT,
            streamed=request.streamed,
            product=request.product,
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
            ask = request.ask
            if request.conversation_id is not None:
                conversation = await conversations.get(session, request.user_id, request.conversation_id)
                run.summary = conversation.summary or ""
                stored, _ = await conversations.messages(
                    session,
                    request.conversation_id,
                    limit=run.settings.max_history_messages + (2 if ask is None else 0),
                    after=conversation.summary_through,
                )
                if ask is None:
                    if len(stored) < 2:
                        raise InvalidInputError("This conversation has no answer to replace.")
                    ask = await self._with_images(session, request, _stored_ask(stored[-2]))
                    if request.change:
                        ask = request.change(ask, run.settings)
                    stored = stored[:-2]
                run.history = [_history_message(message) for message in stored]
            assert ask is not None  # noqa: S101  (only a conversation can be asked to answer again)
            run.ask, run.brief = ask, write_brief(ask, request.preferences)
            run.draft.task_type = ask.task_type
            run.draft.language = ask.details.language
            run.draft.category, run.draft.template = ask.details.action, run.brief.template.name
            check_ask(ask, run.settings)
            needed = {Capability.TEXT_INPUT, Capability.TEXT_OUTPUT}
            if request.streamed:
                needed.add(Capability.STREAMING)
            if ask.images:
                needed.add(Capability.IMAGE_INPUT)
            run.plan = await self._router.plan(session, ask.task_type, frozenset(needed), run.settings)
        return run.plan

    @staticmethod
    async def _with_images(session: AsyncSession, request: AiRequest, ask: Ask) -> Ask:
        """Give a stored question its images again: from the client, or kept ones."""
        if not ask.details.images:
            return ask
        found = request.images
        if not found:
            try:
                ids = [ImageInput(id=image.id) for image in ask.details.images]
                found = await images.prepare(
                    session, request.user_id, ids, await RuntimeSettings.load(session)
                )
            except NotFoundError:
                raise ImageNeededError from None
        return replace(ask, images=found)

    async def _attempt_targets(self, run: Run, plan: RoutePlan) -> AsyncGenerator[str]:
        failed_providers: set[uuid.UUID] = set()
        last_error: ProviderError | None = None
        no_credit: ProviderError | None = None
        busy: BusyModel | None = None
        has_waited = False
        price_missing = False
        brief = run.brief
        assert brief is not None  # noqa: S101  (written by _prepare)
        left = self._resting.in_order(plan.targets)
        while left or (busy and not has_waited):
            if not left:
                # Nobody else could answer. One that is free again soon is better than no answer.
                assert busy is not None  # noqa: S101  (the condition of the loop)
                has_waited = True
                if busy.target.provider_id in failed_providers or not busy.is_free_soon(run.seconds_left):
                    break
                await asyncio.sleep(busy.seconds)
                left = [busy.target]
            target = left.pop(0)
            if target.provider_id in failed_providers:
                continue
            prompt = build_prompt(target, run.settings, run.history, brief, run.summary)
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
            others_left = any(other.provider_id not in failed_providers for other in left)
            tries = plan.retries_before_fallback if others_left else plan.max_retries
            retries = RetryManager(tries, another_model_left=others_left)
            patience = plan.first_text_seconds if others_left else None
            error: ProviderError | None = None
            for retry in range(tries + 1):
                try:
                    async with contextlib.aclosing(self._call(run, target, prompt, plan, patience)) as pieces:
                        async for text in pieces:
                            yield text
                    self._resting.answered(target)
                    return
                except ProviderError as exc:
                    error = last_error = exc
                if run.answer.parts:
                    raise GenerationFailedError(error)  # text was already sent; do not start over
                delay = retries.delay_before_retry(error, retry)
                if delay is None or delay >= run.seconds_left:
                    break
                await asyncio.sleep(delay)
            if error:
                self._resting.failed(target, error)
                if error.category is ErrorCategory.QUOTA_EXHAUSTED:
                    no_credit = no_credit or error
                elif error.category is ErrorCategory.RATE_LIMITED and not has_waited:
                    busy = BusyModel.first(busy, BusyModel(target, error))
            if error and not retries.may_fall_back(error):
                raise GenerationFailedError(error)
            if error is None or run.seconds_left <= 1:
                break
            if retries.affects_whole_provider(error):
                failed_providers.add(target.provider_id)
        if last_error is None:
            raise UnpricedModelError if price_missing else MessageTooLongError
        # Of several reasons, the one that says what to do: try again in a moment, or add credit.
        raise GenerationFailedError((busy and busy.error) or no_credit or last_error)

    async def _call(
        self, run: Run, target: Target, prompt: Prompt, plan: RoutePlan, patience: float | None
    ) -> AsyncGenerator[str]:
        """One call to one provider, noted in the attempts whatever happens."""
        run.answer = answer = AnswerBuilder()
        started = time.perf_counter()
        error: ProviderError | None = None
        outcome: str | None = "INTERRUPTED"
        run.in_flight = True
        try:
            async with contextlib.aclosing(self._chunks(run, target, prompt, plan, patience)) as chunks:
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
        self, run: Run, target: Target, prompt: Prompt, plan: RoutePlan, patience: float | None
    ) -> AsyncGenerator[StreamChunk]:
        """Call the adapter with a time limit on every wait, and with ``patience`` for the first text.

        A complete answer has no first text to wait for, so it always gets the whole time.
        """
        started = time.perf_counter()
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
            finally:
                self._note_quota(run, target, context)
            yield StreamChunk(result.text, result.finish_reason, result.usage)
            return
        chunks: AsyncIterator[StreamChunk] = adapter.stream(context, prompt.request)
        try:
            while True:
                wait = min(plan.timeout_seconds, max(run.seconds_left, 0.1))
                if patience is not None and not run.answer.parts:
                    wait = min(wait, max(started + patience - time.perf_counter(), 0))
                try:
                    async with asyncio.timeout(wait):
                        chunk = await anext(chunks)
                except StopAsyncIteration:
                    return
                except TimeoutError:
                    raise ProviderError(ErrorCategory.TIMEOUT, may_be_billed=True) from None
                except _MALFORMED as exc:
                    raise _unexpected_format(exc) from None
                yield chunk
        finally:
            self._note_quota(run, target, context)
            if isinstance(chunks, AsyncGenerator):
                await chunks.aclose()

    @staticmethod
    def _note_quota(run: Run, target: Target, context: ProviderContext) -> None:
        if context.noted.quota:
            run.draft.quotas[target.model_id] = context.noted.quota

    # --- Long conversations ------------------------------------------------------------------

    def _shorten_history_later(self, run: Run) -> None:
        """Turn the oldest messages into notes once they no longer fit, without making the user wait."""
        limit, prompt = run.settings.max_history_messages, run.prompt
        if not (run.settings.summarize_history and limit and run.saved and prompt and run.request.ask):
            return
        everything_fits = prompt.history_kept == len(run.history) and len(run.history) < limit
        if everything_fits or run.conversation_id in self._background:
            return
        keep = max(2, prompt.history_kept // 4 * 2)  # an even number, so notes end with an answer
        task = asyncio.create_task(self._shorten_history(run, keep))
        self._background[run.conversation_id] = task
        task.add_done_callback(lambda _: self._background.pop(run.conversation_id, None))

    async def _shorten_history(self, run: Run, keep: int) -> None:
        try:
            async with self._sessions() as session:
                conversation = await conversations.get(session, run.request.user_id, run.conversation_id)
                stored, _ = await conversations.messages(
                    session, conversation.id, limit=200, after=conversation.summary_through
                )
            room = min(run.settings.max_context_tokens - 1_000, 18_000) * 3
            transcript = f"Earlier notes:\n{conversation.summary}\n" if conversation.summary else ""
            through = 0
            for question, reply in zip(stored[:-keep:2], stored[1:-keep:2], strict=False):
                source = _history_message(question).turn.source
                about = f"\n(about: {source.text[:1_500]})" if source else ""
                exchange = (
                    f"\nUser: {question.content[:3_000]}{about}\n\nAssistant: {reply.content[:3_000]}\n"
                )
                if through and len((transcript + exchange).encode()) > room:
                    break
                transcript += exchange
                through = reply.sequence
            if not through:
                return
            details = AskDetails(
                action=HISTORY_CATEGORY,
                response_style=ResponseStyle.CONCISE,
                source=Source(kind=SourceKind.PASTED, text=transcript[:30_000]),
            )
            ask = Ask(TaskType.GENERAL_TEXT, "", details)
            notes = await self.answer(AiRequest(run.request.user_id, ask, None, streamed=False, save=False))
            async with self._sessions() as session:
                await conversations.save_summary(
                    session, run.conversation_id, notes.answer, through, notes.request_id
                )
        except AppError as exc:
            # The usage record has the details. The newest messages are still sent, so nothing breaks.
            logger.warning("history_not_shortened", extra={"error": exc.code})
        except Exception:
            logger.exception("history_shortening_failed")

    async def finish_background_work(self) -> None:
        """Wait until histories that are being shortened are done."""
        while self._background:
            await asyncio.wait(set(self._background.values()))

    async def stop_background_work(self) -> None:
        for task in list(self._background.values()):
            task.cancel()
        await self.finish_background_work()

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
        if run.answer.parts and draft.task_type is TaskType.CODING:
            run.code_checks = await asyncio.to_thread(check_answer, run.answer.text, draft.language)
            draft.code_check = overall(run.code_checks)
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
        if (
            run.request.save
            and target
            and run.answer.parts
            and status in {UsageStatus.SUCCESS, UsageStatus.CANCELLED}
        ):
            try:
                await self._save_conversation(run, target, complete=status is UsageStatus.SUCCESS)
            except Exception:
                # The answer exists and is paid for, so deliver it. Its conversation_id will be null.
                logger.exception("conversation_save_failed", extra={"ai_request_id": str(draft.request_id)})

    async def _save_conversation(self, run: Run, target: Target, *, complete: bool) -> None:
        ask = run.ask
        assert ask is not None  # noqa: S101  (an answer exists, so there was a question)
        async with self._sessions() as session:
            run.message_id = await conversations.save_exchange(
                session,
                owner_id=run.request.user_id,
                conversation_id=run.conversation_id,
                is_new=run.request.conversation_id is None,
                question=request_line(ask),
                task_type=ask.task_type,
                details=ask.details.model_dump(mode="json", exclude_defaults=True),
                answer=run.answer.text,
                answer_status=MessageStatus.COMPLETE if complete else MessageStatus.INCOMPLETE,
                code_checks=[check.model_dump(mode="json") for check in run.code_checks],
                model_name=target.model_name,
                request_id=run.draft.request_id,
                images=ask.images,
                keep_images_with=run.settings if run.request.keep_images else None,
                replace_last=run.request.ask is None,
                change_question=run.request.change is not None,
            )
        run.saved = run.message_id is not None

    # --- Presentation ------------------------------------------------------------------------

    @staticmethod
    def _start(run: Run) -> StreamStart:
        assert run.target is not None  # noqa: S101  (text has arrived, so a target was called)
        return StreamStart(
            request_id=run.draft.request_id,
            conversation_id=run.conversation_id if run.request.save else None,
            provider=run.target.provider_name,
            model=run.target.model_name,
            used_fallback=run.target.is_fallback,
            kind=run.ask.details.kind if run.ask else None,
            language=run.draft.language,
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
            source_shortened=bool(run.prompt and run.prompt.source_shortened),
            code_checks=run.code_checks,
            kind=run.ask.details.kind if run.ask else None,
            language=draft.language,
        )

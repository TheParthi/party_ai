# AI orchestration

Everything between "a user sent a message" and "the answer, its cost and its history are stored". The
code is in `apps/backend/app/ai`.

| Module | Responsibility |
|---|---|
| `orchestrator.py` | Runs one request from start to finish; the only module that knows the order |
| `validator.py` | Checks the message before anything is spent |
| `router.py`, `model_registry.py` | Turn a task type into an ordered list of usable models |
| `prompts/` | Versioned instructions for each action, and how attached text is marked: [prompt templates](../text-intelligence/prompt-templates.md) |
| `code_check.py` | Parses the code in an answer without running it: [why](../coding-intelligence/code-execution-security.md) |
| `context.py` | Chooses how much history and attached text fits and builds the prompt |
| `budget.py`, `pricing.py` | Reserve money, estimate and calculate cost |
| `registry.py`, `adapters/` | Provider integrations behind one contract |
| `retry.py` | Which errors are retried, which move to the fallback |
| `normalizer.py`, `streaming.py` | Assemble the answer; encode events; survive disconnects |
| `usage.py` | Writes the usage record and settles the reservation in one transaction |

## Life of a request

```mermaid
sequenceDiagram
  participant C as Client
  participant O as Orchestrator
  participant D as PostgreSQL
  participant P as Provider
  C->>O: message
  O->>D: kill switch, settings, conversation, route
  loop each model in priority order
    O->>D: reserve the worst-case cost (locked)
    O->>P: call with the decrypted key
    alt temporary error
      O->>P: retry after a delay
    else other error
      Note over O: release or keep the reserve, then try the next model
    end
  end
  P-->>O: answer and token counts
  O->>D: usage record + settle the reservation (one transaction)
  O->>D: save question and answer
  O-->>C: answer
```

Complete and streamed answers use the same path. The whole request may take at most 300 seconds.

## Routing

A route belongs to a task type and holds up to five models. Priority 1 is the primary; the others are
fallbacks in order. A model is skipped when it or its provider is off, the provider has no key, or it
lacks a capability the task needs (text in, text out, and streaming for a streamed request, plus any
capability the route requires).

`GENERAL_TEXT`, `IMAGE` and `CODING` can be enabled. `IMAGE` also needs a model that accepts images, and `CODING` has its own
[longest answer](../coding-intelligence/coding-engine.md#models). The other task types exist so that later phases can add processing
without a schema change.

## Retry and fallback

| Error category | Same model again | Next model |
|---|---|---|
| `NETWORK`, `PROVIDER_UNAVAILABLE` | Once while another model is left, up to `max_retries` for the last one. Never when it may already have been billed | Yes |
| `RATE_LIMITED` | Only the last model, up to `max_retries` | Yes, at once |
| `TIMEOUT` | No, it may have been billed | Yes |
| `INVALID_CREDENTIAL`, `QUOTA_EXHAUSTED` | No | Yes, but not to another model of the same provider |
| `UNAUTHORIZED`, `UNSUPPORTED_MODEL`, `UNKNOWN` | No | Yes |
| `INVALID_REQUEST` | No | Yes. It may only be too long for a free limit there, or have a picture that this model cannot read |
| `CONTENT_BLOCKED` | No | No. Another model would only be a way around the refusal |

Delays start between 0.25 and 0.5 seconds and double. A provider's `Retry-After` is followed up to 8
seconds; a longer one ends the tries with this model.

When no other model could answer either, a model whose rate limit ends within 20 seconds is waited for and asked once
more. If that fails too, the user reads that the service is busy, also when another model has no credit: the attempts under
Usage & Billing show both. The attempt names the limit, and its numbers if the provider tells them.

While another model is left, a streamed answer must begin within 15 seconds (30 for programming), or the next
model is asked. The silent one may still be billed, so its whole reserve counts. A model that has begun gets
the full timeout for every piece. Numbers set for the route (time, extra tries) replace all of these.

A model that failed for a passing reason goes behind the others: 30 seconds after a network error, a failure
of the service or a rate limit without `Retry-After`, 60 seconds after a timeout, at most 10 minutes. So the
next question does not wait for it again. It is still asked when no other model answers, and one good answer
gives it its place back. This is kept in the memory of the server and is not stored.

Once text has been sent to the client there is no retry and no fallback, because half an answer from one
model must not continue with another.

## Streaming

Server-Sent Events: `start`, then `delta` for each piece, then `done` or `error`. The response begins only
when the first text has arrived, so a refusal or an early failure is an ordinary HTTP error. The timeout
applies to each wait for the next piece. When the client disconnects, the provider connection is closed,
the usage is recorded as `CANCELLED`, and the partial answer is saved as `INCOMPLETE`.

## Conversations

A conversation belongs to one user; anyone else, administrators included, gets a 404. History is sent
newest first until `max_history_messages` or `max_context_tokens` is reached, and always starts with a
question. Token counts for this purpose are estimated on the high side. When messages no longer fit, a background
request turns the oldest into notes; see [text processing](../text-intelligence/text-processing.md#fitting-the-model).

A question and its answer are stored together after the answer, so a failed request leaves no unanswered
question behind. If saving fails, the answer is still delivered with `conversation_id: null`.

Pictures belong to the question they were sent with. Later requests carry a note that a picture was there, not the picture: see
[image processing](../image-intelligence/image-processing.md).

## Cost

Cost is tokens multiplied by the prices an administrator entered, in INR. Every figure carries a status:

| `cost_status` | Meaning |
|---|---|
| `CALCULATED` | Provider token counts and prices marked as verified |
| `ESTIMATED` | Estimated tokens, unverified prices, or an earlier attempt of unknown cost |
| `UNAVAILABLE` | The provider was called but the cost cannot be worked out. The amount is null, not zero |
| `NOT_CHARGED` | No billable call was made |

These are the platform's own estimates. Only the provider's invoice is authoritative. USD prices need
`usd_to_inr_rate`; until it is set they count as unknown.

## Budgets

The initial limit is ₹500 a month for everyone, a planning figure that administrators can change. Limits
can be daily or monthly, and global, a default for each user, or personal. A personal limit replaces the
default for the same period. Days and months follow the configured timezone.

1. **Reserve.** Before each model is called, its worst case (estimated input plus the maximum output, plus
   the safety margin) is added to what is spent and reserved. If any limit would be passed, the request is
   refused. One PostgreSQL advisory lock covers check and insert, so simultaneous requests cannot both
   take the last rupee.
2. **Reconcile.** Afterwards the reservation becomes the real cost plus the margin, in the same
   transaction as the usage record.

Cautious on purpose:

- A model without a price is never free. By default a fixed allowance (₹2) counts against the budget;
  with the policy `BLOCK` such models are not used.
- After a timeout or an interruption the provider may still charge, so the full reserve counts.
- If the server dies during a request, its reservation keeps counting until the period ends.

This limits what Party requests. It cannot cap the provider's bill: prices can be entered wrongly,
and the key can be used elsewhere. Set a spending limit at the provider as well.

## Kill switch

`POST /system/ai/disable` sets the `ai_requests` flag. Every request reads it, so new requests are refused
at once in all processes. Answers in progress finish.

## Adding a provider

1. Write a class in `adapters/` that extends `ProviderAdapter`: `verify_connection`,
   `list_models`, `find_model`, `generate`, `stream`, and its `AdapterInfo`.
2. Map the provider's errors to `ErrorCategory`, and set `may_be_billed` when work may have been done.
3. Register it in `registry.py` and add tests with recorded response formats to
   `tests/unit/test_adapters.py`.

The orchestrator, the API and the admin panel need no change.

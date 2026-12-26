# Keeping costs under control

Two limits are needed, one here and one at the provider. They do not know of each other.

## In Party

| Control | Where |
|---|---|
| Monthly and daily budget: everybody, each user, one user | Usage & Billing. At first ₹500 a month for everybody |
| Warning before the limit | The percentage beside each budget. The meter changes, for administrators and for the user |
| Most that one question may cost | System Configuration, Request limits. ₹10 at first |
| Questions a minute for each user | The same place. 20 at first |
| Models without a price | System Configuration, Cost estimates: count a fixed sum, or refuse them |
| Use and cost by provider, model, user and day | Usage |
| Stop everything | System Configuration, "Turn off AI" |

How the numbers are made: [cost](../architecture/ai-orchestration.md#cost) and [budgets](../architecture/ai-orchestration.md#budgets).
Speech recognition runs on your server and costs nothing at a provider. Suggestions in meetings are ordinary questions; "at once" makes one for every question that is heard.

## At the provider

**A budget in Party does not limit the provider's bill.** Prices can be typed in wrongly, a timed-out request can still be charged, and the key could be
used elsewhere. For every provider:

1. Make a key for Party alone, in a project of its own. Then its use can be seen and stopped separately.
2. Set a limit that **stops** requests, if the provider has one. Many settings called "budget" or "alert" only send an email.
3. Prefer credit that is paid in advance, without automatic top-up.
4. Look up the limits of a free tier, and whether its texts may be used for training.
5. Compare the invoice with Usage once a month and correct the prices.

| Provider | Where to look |
|---|---|
| Google Gemini | The billing and spending pages of Google AI Studio, and Cloud Billing of the project. A Cloud Billing budget by itself only sends alerts |
| OpenAI | Limits and billing in the settings of the organization and the project |
| Claude, Grok | Their consoles. A subscription to the chat app does not pay for the API |
| Groq, OpenRouter | The limits page of the account. Without bought credit, OpenRouter allows 50 requests a day to its `:free` models (December 2026) |
| Others with the same API as OpenAI | Their billing page. A server of your own has no bill, only a computer |

These pages change. Read there whether a limit stops requests or only warns.

## Free and paid keys

Clients do not know which one you use. Changing the key, the model or the provider needs no new version of the extension or the program. When a free tier is
used up, the next model of the route answers.

### A free and fast line-up

Prices, limits and names as the providers published them in December 2026. They change: the form under AI Models lists what your key offers today.
The answers of these models have not been compared by this project.

| Order | Text and meetings | Pictures | Programming |
|---|---|---|---|
| 1 | Groq `openai/gpt-oss-120b` | Gemini `gemini-3.5-flash-lite` | Groq `openai/gpt-oss-120b` |
| 2 | Gemini `gemini-3.5-flash-lite` | Groq `qwen/qwen3.8-27b` (at most 3 pictures) | Gemini `gemini-3.5-flash-lite` |
| 3 | Groq `openai/gpt-oss-20b` | OpenRouter `google/gemma-4-31b-it:free` | OpenRouter `z-ai/glm-5.3:free` |
| 4 | OpenRouter `google/gemma-4-31b-it:free` | Claude `claude-haiku-5-5` (paid) | Claude `claude-haiku-5-5` (paid) |
| 5 | Claude `claude-haiku-5-5` (paid) | | |

- Groq, free tier: 10 requests a minute, 100 a day and 200,000 tokens a day for each model. No card is needed.
- OpenRouter, `:free` models: 20 a minute and 50 a day together, 1,000 a day once 10 credits have been bought.
- Gemini: the free limits are shown in AI Studio. Google may use what is sent on the free tier to improve its products, so send nothing confidential.
- Claude: $0.10 for a million tokens read and $0.50 written, up to 100,000 tokens in one question. It answers only when all the free ones cannot.
- Speech becomes text on your own server, without a provider and without cost.

How the order is followed, and how fast: [retry and fallback](../architecture/ai-orchestration.md#retry-and-fallback).

Models that think count their thoughts as output. Questions for a long answer (ten marks, mathematics and reasoning) therefore get the maximum length for code. If answers of such a model stop early, raise the maximum answer length under System Configuration.

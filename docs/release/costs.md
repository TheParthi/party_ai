# Keeping costs under control

Two limits are needed, one here and one at the provider. They do not know of each other.

## In QuickAssist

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

**A budget in QuickAssist does not limit the provider's bill.** Prices can be typed in wrongly, a timed-out request can still be charged, and the key could be
used elsewhere. For every provider:

1. Make a key for QuickAssist alone, in a project of its own. Then its use can be seen and stopped separately.
2. Set a limit that **stops** requests, if the provider has one. Many settings called "budget" or "alert" only send an email.
3. Prefer credit that is paid in advance, without automatic top-up.
4. Look up the limits of a free tier, and whether its texts may be used for training.
5. Compare the invoice with Usage once a month and correct the prices.

| Provider | Where to look |
|---|---|
| Google Gemini | The billing and spending pages of Google AI Studio, and Cloud Billing of the project. A Cloud Billing budget by itself only sends alerts |
| OpenAI | Limits and billing in the settings of the organization and the project |
| Others with the same API as OpenAI | Their billing page. A server of your own has no bill, only a computer |

These pages change. Read there whether a limit stops requests or only warns.

## Free and paid keys

Clients do not know which one you use. Changing the key, the model or the provider needs no new version of the extension or the program. When a free tier is
used up, the next model of the route answers.

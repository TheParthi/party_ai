# What each API key does

**API Keys** in the admin panel lists every active key with its use, and one page for each key with the details. The key itself is never shown.

| Figure | Where it comes from |
|---|---|
| Calls today, in the last hour, since the key was added | The attempts in the usage records. A question that needed a second model counts as a call for each |
| Failed, refused for too many calls | The same |
| Tokens and cost | The usage records, with the prices entered under AI Models. An estimate, not the bill |
| Limits left | What the provider said in the headers of its last answer. Providers that say nothing leave this empty |
| Credit left | What you entered as credit, minus the cost since then |
| Runs out | The credit left divided by the cost of a day, over the last seven days |

**Enter your credit** on the page of the key, after you have topped up. No provider tells Party its balance through the API key. Without it there is no date.

A forecast needs at least one day of use. It is a straight line: a new customer or a quiet week changes it. The page says so, and names the people who use the key most.

The overview shows the same forecast for the monthly budget, and **Customers** for each person's limits.

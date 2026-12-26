# Party on AWS with free credits

One small server in Mumbai with everything on it, behind two free addresses. Set up on 26 December 2026.

```
people ── https://partyai.pages.dev ───────┐
you ───── https://partyai-admin.pages.dev ─┤ Cloudflare Pages: front/_worker.js passes everything on
                                           ▼
             https on the server (Caddy) ── website, admin panel ── backend ── PostgreSQL
                                                                      └─ every night: copy to the private bucket
```

The extension and the Windows program know only the `pages.dev` address. When the server moves, change `ORIGIN_HOST` there and nobody has to
install anything again.

| Part | File |
|---|---|
| Server, fixed address, firewall, bucket | [`aws/stack.yml`](../../infrastructure/deploy/aws/stack.yml) |
| First installation | [`aws/first-install.sh`](../../infrastructure/deploy/aws/first-install.sh) |
| https | [`https/`](../../infrastructure/deploy/https/Caddyfile) |
| Free addresses | [`front/_worker.js`](../../infrastructure/deploy/front/_worker.js) |
| Backup every night, 02:30 in India | [`backup.sh`](../../infrastructure/deploy/backup.sh) |

## What it costs, and when it ends

About $14 a month: `t4g.small` $8.20, the public address $3.65, 20 GB of disk $1.80. All from the credits.
**An account on the Free plan closes six months after it was opened, or when the credits are used up**, whichever comes first. It cannot charge a card.
Move before that: a new server from the same files, the newest backup, and the same `.env`.

Cloudflare's free plan passes on 100,000 requests a day.

A free name of its own, `partyai.eu.org`, is prepared for a request to EU.org. Its DNS zone is in Route 53 ($0.50 a month) and has no addresses yet. If EU.org
agrees, the zone gets its addresses; if not, delete the zone.

## Install

1. Create the stack `party` in Mumbai from `stack.yml` with a public subnet and the current image of Ubuntu 24.04 for arm64.
2. Make the packages with the public address: `VITE_BACKEND_URL=https://partyai.pages.dev npm run release`, and copy them to `packages/` in the bucket.
3. On the server, through Systems Manager (Run Command or Session Manager; there is no SSH):
   `bash first-install.sh <bucket> <public address> https://partyai.pages.dev https://partyai-admin.pages.dev`
4. At Cloudflare: one Pages project for each address with `_worker.js`, and the secrets `ORIGIN_HOST` (printed at the end of step 3) and `FRONT_KEY` (from
   `/opt/party/https/.env`).
5. The first administrator: `docker exec -it quickassist-backend-1 python -m app.cli create-admin --email … --name …`
6. **Keep a copy of `/opt/party/shared/.env` away from the server.** Without `CREDENTIAL_ENCRYPTION_KEYS` the saved AI keys cannot be read from a backup.

## Update

Put the new packages into `packages/` (nothing else may be in it) and run `first-install.sh` again. It keeps the settings, backs up the database first, and
[going back](release.md#go-back) works as on any server.

## Restore

```sh
cd /opt/party/current
docker compose --profile full stop backend admin website
docker compose exec -T postgres pg_restore -U quickassist -d quickassist --clean --if-exists < /opt/party/backups/<file>
docker compose -f docker-compose.yml -f infrastructure/deploy/server.yml --profile full up -d --wait
```

## What was measured

On 26 December 2026, from a home connection in India through `partyai.pages.dev`, with the 110M speech model:

| | |
|---|---|
| A small request | 0.18 to 0.3 s, now and then 0.7 s |
| The text of a sentence after it ends | 0.34 to 0.69 s, six sentences of a computer voice, one listener |
| Processor with one listener | about 15% of both cores. 20% is free for ever; above it the server uses saved CPU credits and slows down when they are gone |
| Memory in use with everything running | 0.7 of 1.8 GB before anybody speaks |
| Everything back after a restart of the server | about 35 s |

Step 3 also installs this speech model. The larger one was added by hand on 26 December at 20:18 and is used since then: its publisher replaced the file on
25 December, so the installer refuses it. The tested files are in the bucket, `models/speech/parakeet-600m-en.tar`. First run: 0.38 to 1.00 s after the end of
a sentence, 226 to 743 ms of work for each. To go back: `SPEECH_MODEL=parakeet-110m-en` in `shared/.env`, then `docker compose up -d` as under Restore. Several listeners at once were not measured; `SPEECH_MAX_SESSIONS` is 2.

**A bigger server is not possible on the Free plan.** AWS refused `t4g.medium` on 26 December 2026 ("not available for free plan accounts"), although a dry run
said yes. The stack went back by itself; Party was away for about two minutes. Allowed with 4 GB or more: only `c7i-flex.large` ($62 a month) and
`m7i-flex.large` ($74), which use up the credits in six to eight weeks and need packages for another processor. `t4g.medium` would bring memory only: it has the
same two cores and the same CPU credits.

On the development laptop with two threads, four seconds of speech take the small model 0.11 s and 0.24 GB, the larger one 0.46 s and 0.78 GB.

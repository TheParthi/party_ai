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

## Settings that are added later

`first-install.sh` writes `shared/.env` only once and never changes it. Add lines such as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` there, then use the last
command under [Restore](#restore), which starts what has changed.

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

On 26 December 2026, from a home connection in India through `partyai.pages.dev`, with recorded computer voices, never a real call:

| | Small speech model (110M) | Larger one (600M), used since 20:18 |
|---|---|---|
| Text after the end of a sentence, six sentences | 0.34 to 0.69 s | 0.27 to 1.00 s in two runs |
| The same with two listeners at once, twelve sentences | not measured | 0.29 to 0.72 s, all right |
| 24 sentences, from the last loud sound to the text (0.65 s of silence included) | half within 1.24 s | half within 1.13 s |
| Wrong words of 222 | 5 | 1 |
| Work for a sentence | 65 to 219 ms | 217 to 823 ms |

A small request takes 0.2 to 0.5 s, now and then 1 s or more. After a restart of the server everything is back in about 35 s, after an update in 16 s.

**How long it can listen.** The server earns 24 CPU credits an hour and keeps at most 576. At rest it uses 6. One listener uses about 35 more: a night of rest
(about 180 credits) is enough for some 10 hours. Two at once keep both cores about 60% busy, which is 3 to 4 hours. Without credits listening gets slow. These
hours are calculated from runs of two minutes; no long call was made. `SPEECH_MAX_SESSIONS` is 2.

**Memory.** With two listeners the backend uses 1.0 of the 1.5 GB it may have, and about 0.35 of 1.8 GB stay free.

Step 3 installs the small model. The larger one was added by hand, because its publisher replaced the file on 25 December and the installer refuses the new
one. The tested files are in the bucket, `models/speech/parakeet-600m-en.tar`; Party uses the larger one when both are there. To go back:
`SPEECH_MODEL=parakeet-110m-en` in `shared/.env`, then the last command under Restore.

**A bigger server is not possible on the Free plan.** AWS refused `t4g.medium` on 26 December 2026 ("not available for free plan accounts"), although a dry run
said yes. The stack went back by itself; Party was away for about two minutes. Allowed with 4 GB or more: only `c7i-flex.large` ($62 a month) and
`m7i-flex.large` ($74), which use up the credits in six to eight weeks and need packages for another processor. `t4g.medium` would bring memory only: it has the
same two cores and the same CPU credits.

On the development laptop with two threads, four seconds of speech take the small model 0.11 s and 0.24 GB, the larger one 0.46 s and 0.78 GB.

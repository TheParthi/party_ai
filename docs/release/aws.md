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

## Install

1. Create the stack `party` in Mumbai from `stack.yml` with a public subnet and the current image of Ubuntu 24.04 for arm64.
2. Make the packages with the public address: `VITE_BACKEND_URL=https://partyai.pages.dev npm run release`, and copy them to `packages/` in the bucket.
3. On the server, through Systems Manager (Run Command or Session Manager; there is no SSH):
   `bash first-install.sh <bucket> <public address> https://partyai.pages.dev https://partyai-admin.pages.dev`
4. At Cloudflare: one Pages project for each address with `_worker.js`, and the secrets `ORIGIN_HOST` (printed at the end of step 3) and `FRONT_KEY` (from
   `/opt/party/https/.env`).
5. The first administrator: `docker exec -it quickassist-backend-1 python -m app.cli create-admin --email … --name …`
6. The speech model, checked while it is downloaded; then `docker restart quickassist-backend-1`:

   ```sh
   docker run --rm --user 0 --env-file /opt/party/shared/.env -e SPEECH_MODEL_DIR=/models -v /opt/party/shared/speech:/models \
     quickassist-backend python -m app.cli install-speech --model parakeet-110m-en
   chmod -R a+rX /opt/party/shared/speech
   ```

7. **Keep a copy of `/opt/party/shared/.env` away from the server.** Without `CREDENTIAL_ENCRYPTION_KEYS` the saved AI keys cannot be read from a backup.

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
| Memory in use with everything running | 0.7 of 1.8 GB before anybody speaks |
| Everything back after a restart of the server | about 35 s |

The larger speech model is not installed there. Its publisher replaced the file on 25 December 2026, so the installer refuses it: the checksum is not the one
of the file that was tested. Several listeners at once were not measured; `SPEECH_MAX_SESSIONS` is 2.

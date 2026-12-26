# Releases

How to make the packages, install them, upgrade, and go back. Nothing here publishes anything.
GitHub can do it too: [releases](../development/git-workflow.md#make-a-release) and [deployment](../development/git-workflow.md#deployment).

## Make the packages

```sh
npm run check                      # must pass
npm run release                    # everything, into release/<version>
npm run release -- --no-desktop    # without the Windows installer
```

It refuses to run with changes that are not committed. **The website offers the newest version in `release` for download**, so a new release is online at once when the
website runs on the same folder. For a server with its own address:

```powershell
$env:VITE_BACKEND_URL = 'https://assistant.example.com'; npm run release
```

| File | For |
|---|---|
| `party-extension-chrome-<version>.zip` | Chrome Web Store, or unpacked with "Load unpacked" |
| `party-extension-edge-<version>.zip` | Microsoft Edge Add-ons. The same files as for Chrome |
| `Party_<version>_x64-setup.exe` | Windows. [Sign it](../desktop/packaging.md#signing) before you give it to others |
| `party-server-<version>.zip` | The server: backend, admin panel, website, containers and guides, exactly as committed. The website never offers it |
| `SHA256SUMS.txt`, `RELEASE.txt` | Checksums; version, commit, server address and whether the installer is signed |

The stores review extensions. They will ask why the optional access to all sites and `tabCapture` are needed: [permissions](../extension/permissions.md).
They also want a privacy statement: [what goes where](../security/privacy.md) is the basis for one.

## Install a server

You need Docker with Compose. For anything but a trial, also a domain with TLS in front of it.

1. Unpack `party-server-<version>.zip`.
2. Create `.env`: `node infrastructure/scripts/setup-env.mjs` makes one with random secrets. For production start from
   `.env.production.example`; the values are explained in `.env.example`.
3. Optional, for meetings: put a speech model into `.models/speech`. `npm run speech:install` does it on a computer with the development
   setup; copy the folder.
4. Copy the packages for your customers into `release/<version>` beside the server's files.
   `docker compose --profile full up -d --build` starts the admin panel on port 5180 and the website on 5200.
5. The first administrator:
   `docker compose exec -it backend python -m app.cli create-admin --email you@example.com --name "Your Name"`
6. Open the admin panel, add a provider, a model and a route, and set a budget. **Set a [spending limit at the provider](costs.md) too.**
7. Under **Website**, enter who runs Party, and read the pages that speak in your name: [before it is public](../plans/website.md#before-it-is-public).

The most important settings:

| Setting | Remember |
|---|---|
| `CREDENTIAL_ENCRYPTION_KEYS` | **Back it up, apart from the database.** Without it stored provider keys cannot be read |
| `JWT_SECRET` | Changing it signs everybody out |
| `ENVIRONMENT=production` | Refuses to start with unsafe values |
| `CORS_ORIGINS` | The address of the admin panel, with `https` |
| `WEBSITE_URL` | The address of the [website](../plans/website.md), with `https`. Links in emails lead there, and the website is built with it so that [search engines](../plans/website.md#search-engines-and-shared-links) find it. After a change, build again |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | The live keys, or both empty. The server refuses to start with test keys: [paying](../plans/plans-and-limits.md#paying-on-the-website) |
| `MAIL_HOST`, `MAIL_PORT`, `MAIL_USER`, `MAIL_PASSWORD`, `MAIL_FROM` | Your mail server, for [forgotten passwords](../plans/website.md#emails). Without it an administrator sets new ones |
| `FORWARDED_ALLOW_IPS` | The address of your proxy, so that limits count each visitor and not the proxy |
| Proxy | Must pass WebSockets on for `/api/v1/speech/stream`, and not buffer `text/event-stream` |

## Upgrade

Steps 1 to 4 as one command, with a check at the end: `bash update-server.sh <folder with the packages> <folder of Party>`. The script is in
`infrastructure/deploy` of the server package. It keeps the settings, the speech model and the downloads in `shared`, so nothing has to be copied,
and it installs the first time too, when `shared/.env` is there. By hand:

1. **Back up the database and `.env`:**
   `docker compose exec -T postgres pg_dump -U quickassist -Fc quickassist > before.dump`
2. Unpack the new server package into a new folder, and copy `.env`, `.models` and `release` into it. Compose finds the same database, because the project is
   always called `quickassist`.
3. Compare `.env.example` with your `.env` for new settings. All new ones have a default.
4. `docker compose --profile full up -d --build`. The backend updates the tables before it starts.
5. Extension: replace the files in the folder that is loaded, and press the round arrow at `chrome://extensions`. Stores update by themselves.
6. Windows: open the new installer. Settings and session stay.

Upgrade the server first; older clients keep working with a newer server. **0.16 adds tables** for plans and tracking. From then on everybody except administrators has the
limits of the free plan, also people who had none before: publish plans, give extras, or turn on "Free for everybody" first.

## Go back

Start the old folder again. After `update-server.sh` the folder before is in `versions`, and the backup in `backups`. If the newer version had changed the tables, restore the backup first; this **deletes what was added since**:

```sh
docker compose --profile full stop backend admin website
docker compose exec -T postgres pg_restore -U quickassist -d quickassist --clean --if-exists < before.dump
```

An older Windows version can be installed after uninstalling the newer one without deleting the application data.

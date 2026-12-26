# Branches, checks, releases and deployment

The repository: `https://github.com/TheParthi/party_ai`. It is public, but [not open source](../../LICENSE).

## Branches

| Branch | For | How something gets there |
|---|---|---|
| `develop` | Daily work | `git push origin develop`, or a pull request |
| `main` | What is finished and passed every check | Only moved forward to a commit of `develop` for which **CI passed** is green |
| `feature/…`, `fix/…`, `ci/…` | One larger piece of work, for a few days | Start from `develop`, come back with a pull request, and are deleted |
| `whisper-unfinished` | Parked: speech recognition through a provider | Nothing |

GitHub refuses to overwrite or delete `main` and `develop`, for everybody.

```sh
git switch develop
git pull --ff-only                    # get what is new
npm run check                         # before a commit; "npm run secrets:check" is part of it
git add <the files you mean>          # never "git add ."
git commit
git push origin develop               # starts CI
```

When CI is green, `main` follows:

```sh
git fetch origin
git push origin origin/develop:main
```

Never commit `.env`. The secret scan of the project and GitHub's own both look for keys.

## What CI does

[`ci.yml`](../../.github/workflows/ci.yml) runs for every push to `develop` and every pull request into it.

| Job | What |
|---|---|
| Backend | Tests with a real PostgreSQL, lint, format, types, shared types, secret scan |
| Admin panel, Website, Extension | Tests, lint, types, build |
| Browser tests | The built extension and the built website in Chromium, with the real backend and a scripted model |
| Windows application | Tests, lint and types, also of the native part, on Windows |
| Server | Makes the packages, installs them on an empty machine with the rules for production, updates, and restores the backup |
| CI passed | Green only if all others are. `main` asks for it |

Not in CI, because it needs keys that do not belong on GitHub: `npm run test:payment` (Razorpay test keys) and the
[tests against a real provider](local-development.md#tests-against-a-real-provider). Not possible there: a real microphone and a real meeting.

## Make a release

1. Raise the version, and get the commit to `main`. `git grep -ln '<old version>' -- ':!docs'` lists every file that carries it: the
   `package.json` files and their lock, `config.py` and `pyproject.toml` of the backend, `Cargo.toml` and `tauri.conf.json` of the Windows
   application (and `Cargo.lock`), and two of its test files.
2. Tag it. The tag must be `v` and the version in `package.json`:

   ```sh
   git tag -a v0.19.0 -m "Party 0.19.0" origin/main
   git push origin v0.19.0
   ```

3. [`release.yml`](../../.github/workflows/release.yml) makes all packages on a clean Windows machine and keeps them in a **draft** under Releases. Only you see it.
   **Publishing the draft lets everybody download the packages**, also people without an account at Party. Deployment does not need that.

If the clients should start with your server's address, set the repository variable `PARTY_SERVER_URL` first (Settings, Secrets and variables, Actions, Variables).
The installer is [not signed](../desktop/packaging.md#signing).

## Deployment

The first server runs on AWS and is updated through Systems Manager, without SSH: [Party on AWS](../release/aws.md). The rest of this part is for a server
with SSH.

**There is no server yet, so [`deploy.yml`](../../.github/workflows/deploy.yml) has never reached one.** What it starts on the server,
[`update-server.sh`](../../infrastructure/deploy/update-server.sh), runs in CI for every change.

Once, on the server (Linux with 4 GB of memory, Docker with Compose, `unzip` and `curl`):

1. A user for deployment that may use Docker, and an SSH key only for this purpose in its `~/.ssh/authorized_keys`.
2. `~/party/shared/.env`: the settings, as in [Install a server](../release/release.md#install-a-server). Keep a copy somewhere else.
3. A proxy with TLS in front of ports 5200 (website) and 5180 (admin panel). Nothing listens on the public network without it.

Once, on GitHub (Settings, Environments, `production`):

| Name | Kind | Value |
|---|---|---|
| `DEPLOY_SSH_KEY` | Secret | The private key |
| `DEPLOY_KNOWN_HOSTS` | Secret | What `ssh-keyscan <server>` prints. Compare it with the server's own key |
| `DEPLOY_HOST`, `DEPLOY_USER` | Variable | Address and user |
| `DEPLOY_PORT`, `DEPLOY_PATH` | Variable | Only if they are not `22` and `party` |

Then, for each release: Actions, **Deploy**, Run workflow on `main`, enter the tag, and approve it. It backs up the database, builds, starts, checks the
version that answers, and only then offers the new downloads. If something fails it stops and says how to [go back](../release/release.md#go-back).

The secrets of Party (`.env`: database, encryption, Razorpay, mail) stay on the server and are never stored on GitHub.

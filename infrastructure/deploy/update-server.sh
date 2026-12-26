#!/usr/bin/env bash
# Installs a release on a server, or updates the one that runs there. It runs ON the server.
#
#   bash update-server.sh <folder with the packages of one release> <folder of Party on this server>
#
# In the folder of Party:
#   shared/.env       the settings and secrets. You make it once; this script only reads it
#   shared/release    what signed-in people download, one folder for each version
#   shared/speech     the speech model, if there is one
#   versions/         the server's files, one folder for each update
#   current           points to the one that runs
#   backups/          the database as it was before each update
#
# Needs Docker with Compose, unzip and curl. The guide: docs/release/release.md
set -euo pipefail
umask 022

fail() { echo "STOPPED: $*" >&2; exit 1; }

[ $# -eq 2 ] || fail "usage: update-server.sh <folder with the packages> <folder of Party>"
packages=$(cd "$1" && pwd)
mkdir -p "$2"
party=$(cd "$2" && pwd)

for tool in docker unzip curl sha256sum; do command -v "$tool" > /dev/null || fail "$tool is not installed"; done
docker compose version > /dev/null || fail "Docker Compose is not installed"

shopt -s nullglob
servers=("$packages"/party-server-*.zip)
[ ${#servers[@]} -eq 1 ] || fail "$packages must hold exactly one party-server-<version>.zip"
version=$(basename "${servers[0]}" .zip)
version=${version#party-server-}
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "$version is not a version"

echo "== The packages are complete and unchanged"
(cd "$packages" && sha256sum --check --strict SHA256SUMS.txt)

[ -s "$party/shared/.env" ] || fail "$party/shared/.env is missing. Make it first: docs/release/release.md"
chmod 600 "$party/shared/.env"
mkdir -p "$party"/shared/release "$party"/shared/speech "$party"/versions "$party"/backups
chmod 700 "$party/backups"

stamp=$(date -u +%Y%m%d-%H%M%S)

# By its label, so that a Party which was started by hand is found too.
database() { docker ps -q --filter label=com.docker.compose.project=quickassist --filter label=com.docker.compose.service=postgres; }
compose() { (cd "$1" && shift && docker compose -f docker-compose.yml -f infrastructure/deploy/server.yml --profile full "$@"); }

if [ -z "$(database)" ] && [ -e "$party/current" ]; then
  compose "$party/current" up -d --wait postgres
fi
if [ -n "$(database)" ]; then
  backup="$party/backups/$stamp-before-$version.dump"
  echo "== Backup of the database: $backup"
  (umask 077 && docker exec "$(database)" sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > "$backup.part")
  [ -s "$backup.part" ] || fail "the backup is empty"
  mv "$backup.part" "$backup"
elif docker volume inspect quickassist_pgdata > /dev/null 2>&1; then
  fail "there is a database of Party on this server, but it does not run, so it cannot be backed up. Start it first"
fi

new="$party/versions/$version-$stamp"
echo "== The server's files: $new"
unzip -q "${servers[0]}" -d "$new.zip"
mv "$new.zip/party-server-$version" "$new"
rmdir "$new.zip"
ln -s "$party/shared/.env" "$new/.env"
ln -s "$party/shared/release" "$new/release"
mkdir -p "$new/.models"
ln -s "$party/shared/speech" "$new/.models/speech"

echo "== Build. What runs now keeps running"
compose "$new" build

how_to_go_back() {
  echo
  echo "THE UPDATE TO $version DID NOT SUCCEED. The last lines of the backend:" >&2
  compose "$new" logs --no-color --tail 60 backend >&2 || true
  if [ -e "$party/current" ]; then
    echo "To go back: $party/current still points to the version before. docs/release/release.md, 'Go back'" >&2
  fi
}
trap how_to_go_back ERR

echo "== Start. The backend updates the tables before it answers"
# The web servers look up the backend's address only when they start, so they start again together with it.
compose "$new" up -d --wait --wait-timeout 300 --force-recreate backend admin website

echo "== Each part answers, with the new version"
port() { compose "$new" port "$1" "$2"; }
get() { curl --fail --silent --show-error --retry 10 --retry-delay 1 --retry-connrefused "$@"; }
get "http://$(port backend 8200)/api/v1/health" > /dev/null
get "http://$(port admin 8080)/api/v1/health" > /dev/null
get "http://$(port website 8080)/" > /dev/null
running=$(get "http://$(port website 8080)/api/v1/system/version")
[[ $running == *"\"$version\""* ]] || { echo "The server says $running, not $version" >&2; false; }
trap - ERR

# Only now, so that nobody downloads a program that is newer than the server.
echo "== The downloads"
mkdir -p "$party/shared/release/$version"
for file in "$packages"/party-extension-*.zip "$packages"/Party_*_x64-setup.exe; do
  cp "$file" "$party/shared/release/$version/"
done
chmod -R a+rX "$party/shared/release" "$party/shared/speech"

ln -sfn "$new" "$party/current"
echo
echo "Party $version runs."

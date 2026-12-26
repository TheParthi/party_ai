#!/usr/bin/env bash
# The first installation on the server of stack.yml. It runs there, as root. Running it again changes no secret.
#   bash first-install.sh <bucket> <public address> <website, https://...> <admin panel, https://...>
# The packages of one release are in s3://<bucket>/packages/.  The guide: docs/release/aws.md
set -euo pipefail
export PATH=$PATH:/usr/local/bin:/snap/bin HOME=${HOME:-/root}
[ $# -eq 4 ] || { echo "usage: first-install.sh <bucket> <public address> <website> <admin panel>" >&2; exit 1; }
bucket=$1 dashed=${2//./-} website=$3 admin=$4
party=/opt/party
umask 077
mkdir -p "$party/shared" "$party/https"

if [ ! -s "$party/shared/.env" ]; then
  password=$(openssl rand -hex 18)
  cat > "$party/shared/.env" <<END
ENVIRONMENT=production
POSTGRES_USER=quickassist
POSTGRES_PASSWORD=$password
POSTGRES_DB=quickassist
DATABASE_URL=postgresql+asyncpg://quickassist:$password@127.0.0.1:5544/quickassist
JWT_SECRET=$(openssl rand -hex 48)
CREDENTIAL_ENCRYPTION_KEYS=server1:$(openssl rand -base64 32)
COOKIE_SECURE=true
CORS_ORIGINS=$admin
WEBSITE_URL=$website
LOG_LEVEL=INFO
LOG_FORMAT=json
DOCS_ENABLED=false
PROVIDER_ALLOW_PRIVATE_URLS=false
# The web servers of Party, in Docker's own networks. They name the visitor.
FORWARDED_ALLOW_IPS=172.16.0.0/12
SPEECH_THREADS=2
SPEECH_MAX_SESSIONS=2
RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
MAIL_HOST=
END
fi

packages=$(mktemp -d)
trap 'rm -rf "$packages"' EXIT
aws s3 cp "s3://$bucket/packages/" "$packages/" --recursive --only-show-errors
unzip -p "$packages"/party-server-*.zip '*/infrastructure/deploy/update-server.sh' > "$packages/update-server.sh"
bash "$packages/update-server.sh" "$packages" "$party"

# Without a speech model Party cannot listen. It is checked while it is downloaded.
if ! ls "$party"/shared/speech/*/tokens.txt > /dev/null 2>&1; then
  if docker run --rm --user 0 --env-file "$party/shared/.env" -e SPEECH_MODEL_DIR=/models -v "$party/shared/speech:/models" \
    quickassist-backend python -m app.cli install-speech --model parakeet-110m-en; then
    chmod -R a+rX "$party/shared/speech"
    docker restart quickassist-backend-1 > /dev/null
  else
    echo "WARNING: no speech model, so Party cannot listen yet. Run this script again." >&2
  fi
fi

if [ ! -s "$party/https/.env" ]; then
  printf 'WEBSITE_HOST=web-%s.sslip.io\nADMIN_HOST=admin-%s.sslip.io\nFRONT_KEY=%s\n' "$dashed" "$dashed" "$(openssl rand -hex 32)" > "$party/https/.env"
fi
cp "$party/current/infrastructure/deploy/https/compose.yml" "$party/current/infrastructure/deploy/https/Caddyfile" "$party/https/"
chmod 644 "$party/https/Caddyfile"
(cd "$party/https" && docker compose up -d --force-recreate)

printf '0 21 * * * root bash %s/current/infrastructure/deploy/backup.sh %s %s >> /var/log/party-backup.log 2>&1\n' "$party" "$party" "$bucket" > /etc/cron.d/party-backup
chmod 644 /etc/cron.d/party-backup
docker builder prune -f --filter until=1h > /dev/null
echo "Installed. https://web-$dashed.sslip.io and https://admin-$dashed.sslip.io"

#!/usr/bin/env bash
# Every night: a copy of the database on this server and in the bucket. Safe to run by hand at any time.
#   bash backup.sh <folder of Party> <bucket>
set -euo pipefail
export PATH=$PATH:/usr/local/bin:/snap/bin HOME=${HOME:-/root}
party=$1 bucket=$2
name="nightly-$(date -u +%Y%m%d-%H%M%S).dump"
file="$party/backups/$name"
trap 'code=$?; rm -f "$file.part"; [ $code = 0 ] || echo "$(date -u) BACKUP FAILED"' EXIT
umask 077
mkdir -p "$party/backups"
database=$(docker ps -q --filter label=com.docker.compose.project=quickassist --filter label=com.docker.compose.service=postgres)
docker exec "$database" sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > "$file.part"
# A copy that cannot be read is none.
docker exec -i "$database" pg_restore --list < "$file.part" | grep -q 'TABLE DATA public users'
mv "$file.part" "$file"
find "$party/backups" -name 'nightly-*.dump' | sort | head -n -7 | xargs -r rm -f
aws s3 cp "$file" "s3://$bucket/backups/$name" --only-show-errors
echo "$(date -u) saved $name, $(stat -c %s "$file") bytes, here and in the bucket"

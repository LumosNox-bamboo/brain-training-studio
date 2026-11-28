#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")/.."

if [ ! -f collector/wrangler.jsonc ]; then
  printf '%s\n' '线上收集端尚未配置。' >&2
  exit 1
fi

umask 077
mkdir -p norm-data
staging=$(mktemp -d norm-data/.sync.XXXXXX)
trap 'rm -rf -- "$staging"' EXIT

if [ -x norm-data/wrangler ]; then
  set -- ./norm-data/wrangler
else
  set -- npx --yes wrangler@4.169.0
fi
if ! env -u CLOUDFLARE_API_TOKEN -u CLOUDFLARE_ACCOUNT_ID "$@" d1 export RESULTS \
  --remote --config collector/wrangler.jsonc --profile brain-study-personal --table submissions \
  --output "$staging/export.sql" --skip-confirmation > "$staging/wrangler.log" 2>&1; then
  sed -E 's#https://[^[:space:]]+\?[^[:space:]]+#（链接已隐藏）#g' "$staging/wrangler.log" >&2
  exit 1
fi

sqlite3 -bail "$staging/online.sqlite" < "$staging/export.sql"
count=$(sqlite3 -bail "$staging/online.sqlite" "SELECT count(*) FROM submissions WHERE form = 'A1';")
mv -f -- "$staging/online.sqlite" norm-data/online.sqlite
printf '线上 A1 答卷 %s 份。刷新 http://127.0.0.1:4173/stats 查看。\n' "$count"

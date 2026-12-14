#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRANCH="${DEPLOY_BRANCH:-main}"

cd "$ROOT_DIR"

echo "==> [1/6] Pulling latest code from origin/${BRANCH}..."
BEFORE_SELF_SHA="$(sha256sum "$0" | awk '{print $1}')"
git fetch origin "$BRANCH"
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"
AFTER_SELF_SHA="$(sha256sum "$0" | awk '{print $1}')"

if [ "$BEFORE_SELF_SHA" != "$AFTER_SELF_SHA" ] && [ "${DEPLOY_REEXECED:-0}" != "1" ]; then
  echo "deploy-phone.sh updated -> re-executing latest version..."
  export DEPLOY_REEXECED=1
  exec bash "$0" "$@"
fi

echo "==> [2/6] Checking workspace dependencies..."
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=2048}"
LOCK_SHA_FILE=".last-deploy-lock.sha256"
CURRENT_LOCK_SHA="$(sha256sum package-lock.json | awk '{print $1}')"
PREVIOUS_LOCK_SHA="$(cat "$LOCK_SHA_FILE" 2>/dev/null || true)"

if [ ! -d node_modules ] || [ "$CURRENT_LOCK_SHA" != "$PREVIOUS_LOCK_SHA" ]; then
  echo "package-lock.json changed (or node_modules missing) -> running npm ci..."
  npm ci --no-audit --no-fund
  echo "$CURRENT_LOCK_SHA" > "$LOCK_SHA_FILE"
else
  echo "package-lock.json unchanged -> skipping npm ci."
fi

echo "==> [3/6] Generating Prisma Client & running database migrations..."
npm --workspace apps/api run prisma:generate
npm --workspace apps/api run prisma:deploy

echo "==> [4/6] Building API & Web for production..."
npm --workspace apps/api run build
rm -rf apps/web/.next
if ! npm --workspace apps/web run build; then
  echo "Web build failed on first attempt, cleaning .next and retrying once..."
  rm -rf apps/web/.next
  npm --workspace apps/web run build
fi

echo "==> [5/6] Reloading PM2 processes..."
if pm2 describe tutorconnect-api >/dev/null 2>&1; then
  pm2 startOrReload deploy/ecosystem.config.cjs --update-env
else
  pm2 start deploy/ecosystem.config.cjs
fi
pm2 save

echo "==> [6/6] Running healthchecks..."
for i in $(seq 1 60); do
  if curl -sf http://127.0.0.1:3001/api/v1/health >/dev/null; then
    echo "API is healthy."
    break
  fi
  if [ "$i" -eq 60 ]; then
    echo "ERROR: API failed healthcheck!" >&2
    pm2 logs tutorconnect-api --lines 40 --nostream || true
    exit 1
  fi
  sleep 1
done

for i in $(seq 1 40); do
  if curl -sf http://127.0.0.1:3000 >/dev/null; then
    echo "Web is healthy."
    break
  fi
  if [ "$i" -eq 40 ]; then
    echo "ERROR: Web failed healthcheck!" >&2
    pm2 logs tutorconnect-web --lines 40 --nostream || true
    exit 1
  fi
  sleep 1
done

echo "Deploy completed successfully!"

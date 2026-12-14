#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BRANCH="${DEPLOY_BRANCH:-main}"

cd "$ROOT_DIR"

echo "==> [1/6] Pulling latest code from origin/${BRANCH}..."
git fetch origin "$BRANCH"
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"

echo "==> [2/6] Installing workspace dependencies..."
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=2048}"
npm ci --no-audit --no-fund

echo "==> [3/6] Generating Prisma Client & running database migrations..."
npm --workspace apps/api run prisma:generate
npm --workspace apps/api run prisma:deploy

echo "==> [4/6] Building API & Web for production..."
npm --workspace apps/api run build
npm --workspace apps/web run build

echo "==> [5/6] Reloading PM2 processes..."
if pm2 describe tutorconnect-api >/dev/null 2>&1; then
  pm2 startOrReload deploy/ecosystem.config.cjs --update-env
else
  pm2 start deploy/ecosystem.config.cjs
fi
pm2 save

echo "==> [6/6] Running healthchecks..."
for i in $(seq 1 20); do
  if curl -sf http://127.0.0.1:3001/api/v1/health >/dev/null; then
    echo "API is healthy."
    break
  fi
  if [ "$i" -eq 20 ]; then
    echo "ERROR: API failed healthcheck!" >&2
    pm2 logs tutorconnect-api --lines 40 --nostream || true
    exit 1
  fi
  sleep 1
done

for i in $(seq 1 20); do
  if curl -sf http://127.0.0.1:3000 >/dev/null; then
    echo "Web is healthy."
    break
  fi
  if [ "$i" -eq 20 ]; then
    echo "ERROR: Web failed healthcheck!" >&2
    pm2 logs tutorconnect-web --lines 40 --nostream || true
    exit 1
  fi
  sleep 1
done

echo "Deploy completed successfully!"

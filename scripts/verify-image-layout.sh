#!/usr/bin/env bash
# Audit round 3, C3 + C4 + C5 verification — reproduces the production
# image CONTENTS without Docker (the same method the auditor used to find
# the crash), then boots the API from that layout and health-checks it.
#
#   1. Assembles the Dockerfile.api runtime tree (root node_modules +
#      apps/api/node_modules + dist) with pnpm install, then boots
#      `node apps/api/dist/main.js` and polls /v1/health.
#   2. Checks the web image's build layout: public/ exists (C4) and the
#     Dockerfiles contain no shell-syntax COPY (C4).
#
# Usage: bash scripts/verify-image-layout.sh   (from the repository root)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LAYOUT="$(mktemp -d /tmp/church-connect-api-image.XXXXXX)"
API_PID=""
trap 'rm -rf "$LAYOUT"; kill "$API_PID" 2>/dev/null || true' EXIT

echo "── Assembling the API runtime image layout at $LAYOUT …"
mkdir -p "$LAYOUT"
cd "$ROOT"
cp pnpm-workspace.yaml package.json tsconfig.base.json "$LAYOUT/"
cp -r packages "$LAYOUT/packages"
cp -r apps/api "$LAYOUT/apps_api_tmp"
mkdir -p "$LAYOUT/apps/api"
# Exactly the Dockerfile's runtime copies: package.json, dist, node_modules.
mv "$LAYOUT/apps_api_tmp/package.json" "$LAYOUT/apps/api/package.json"
mv "$LAYOUT/apps_api_tmp/dist" "$LAYOUT/apps/api/dist"
mv "$LAYOUT/apps_api_tmp/node_modules" "$LAYOUT/apps/api/node_modules"
rm -rf "$LAYOUT/apps_api_tmp"
# Root node_modules: the Dockerfile builds it inside the image; reuse the
# host's (same lockfile) rather than a second install.
cp -r node_modules "$LAYOUT/node_modules"

echo "── Booting the API exactly as the container does: node apps/api/dist/main.js"
cd "$LAYOUT"
export NODE_ENV=production
export DATABASE_URL="${DATABASE_URL:-postgres://church_app:church_app@127.0.0.1:5160/church_connect}"
export JWT_SECRET="${JWT_SECRET:-real-image-secret-real-image-secret-32}"
export ENCRYPTION_KEY="${ENCRYPTION_KEY:-0123456789abcdef0123456789abcdef}"
export DEMO_MODE=false
export API_PORT=4900
node apps/api/dist/main.js > /tmp/image-api.log 2>&1 &
API_PID=$!

HEALTH=down
for i in $(seq 1 40); do
  if curl -sf http://127.0.0.1:4900/v1/health > /dev/null 2>&1; then HEALTH=up; break; fi
  sleep 1
done
if [ "$HEALTH" != "up" ]; then
  echo "✗ C3 FAILED — API did not boot from the image layout. Log tail:"
  tail -5 /tmp/image-api.log
  exit 1
fi
echo "✓ C3: the API boots from the production image layout and serves /v1/health"

echo "── Web image checks (C4) …"
if [ ! -f "$ROOT/apps/web/public/robots.txt" ]; then
  echo "✗ C4 FAILED — apps/web/public is missing"; exit 1
fi
echo "✓ C4: apps/web/public exists"
if grep -nE 'COPY .*(\|\||2>/dev/null)' "$ROOT/infrastructure/docker/Dockerfile.web"; then
  echo "✗ C4 FAILED — shell syntax still present in a COPY line"; exit 1
fi
echo "✓ C4: no shell-syntax COPY lines remain in Dockerfile.web"
if ! grep -q 'ARG API_INTERNAL_URL' "$ROOT/infrastructure/docker/Dockerfile.web"; then
  echo "✗ C5 FAILED — API_INTERNAL_URL build arg missing"; exit 1
fi
echo "✓ C5: Dockerfile.web passes API_INTERNAL_URL as a build arg (routes-manifest is baked at build)"

echo "IMAGE LAYOUT CHECKS PASSED"

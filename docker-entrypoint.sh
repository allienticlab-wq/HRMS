#!/bin/sh
set -e

mkdir -p /app/storage/uploads

if [ "${AUTO_DB_PUSH:-true}" = "true" ] && { [ -n "${DATABASE_URL:-}" ] || [ -n "${SQL_HOST:-}" ]; }; then
  echo "[Allientic HRMS] Syncing PostgreSQL schema..."
  ATTEMPT=1
  MAX_ATTEMPTS=10
  until npx drizzle-kit push --config=src/db/drizzle.config.ts --force; do
    if [ "$ATTEMPT" -ge "$MAX_ATTEMPTS" ]; then
      echo "[Allientic HRMS] Warning: Schema push did not succeed after ${MAX_ATTEMPTS} attempts; continuing startup..."
      break
    fi
    echo "[Allientic HRMS] Waiting for PostgreSQL (${ATTEMPT}/${MAX_ATTEMPTS})..."
    ATTEMPT=$((ATTEMPT + 1))
    sleep 3
  done
fi

echo "[Allientic HRMS] Starting server on port ${PORT:-3000}..."
exec npm run start

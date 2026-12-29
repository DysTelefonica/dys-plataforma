#!/bin/sh
set -e
# Runs own additive migrations when DATABASE_URL is configured; without it, impersonation is rejected.
if [ -n "$DATABASE_URL" ]; then node dist/server/migrate.js; fi
exec node dist/server/index.js

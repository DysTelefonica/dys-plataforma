#!/bin/sh
set -e
# Also starts without a database: only impersonation ("Ver como") requires it and is rejected otherwise.
if [ -n "$DATABASE_URL" ]; then node dist/server/migrate.js; fi
exec node dist/server/index.js

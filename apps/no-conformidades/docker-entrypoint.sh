#!/bin/sh
set -e
# Sin base de datos también arranca: solo la usa «Ver como», que entonces se rechaza.
if [ -n "$DATABASE_URL" ]; then node dist/server/migrate.js; fi
exec node dist/server/index.js

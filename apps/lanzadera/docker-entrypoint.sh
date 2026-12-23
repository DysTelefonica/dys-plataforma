#!/bin/sh
set -e
node dist/server/migrate.js
exec node dist/server/index.js

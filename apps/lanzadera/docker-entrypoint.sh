#!/bin/sh
set -e
# Sin definir, migra. Con 0, la migración va como paso aparte (véase README.md).
case "${MIGRAR_AL_ARRANCAR-1}" in
  1) node dist/server/migrate.js ;;
  0) ;;
  *)
    echo "MIGRAR_AL_ARRANCAR must be 0 or 1 (unset means 1): the server does not start" >&2
    exit 1
    ;;
esac
exec node dist/server/index.js

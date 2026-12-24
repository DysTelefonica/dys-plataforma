#!/bin/sh
# Comprueba los ajustes, rellena las plantillas en /tmp (el resto del disco puede ser de solo lectura) y arranca nginx.
set -eu

plantillas=/etc/nginx/puerta
destino=/tmp/puerta
mkdir -p "$destino"

error=0
for nombre in $(grep -oh '\${PUERTA_[A-Z_]*}' "$plantillas"/*.template | tr -d '${}' | sort -u); do
  valor=$(printenv "$nombre" || true)
  # Un valor que no sea una dirección podría colar directivas en la configuración.
  if [ "$nombre" = PUERTA_RESOLVER ]; then forma='^[0-9.]+$'; else forma='^[A-Za-z0-9._-]+:[0-9]+$'; fi
  if [ "$(printf '%s\n' "$valor" | wc -l)" -ne 1 ] || ! printf '%s\n' "$valor" | grep -Eq "$forma"; then
    echo "puerta: falta $nombre o no es válido (se espera equipo:puerto; en PUERTA_RESOLVER, una IP)." >&2
    error=1
  fi
done
[ "$error" -eq 0 ] || exit 1

variables=$(grep -oh '\${PUERTA_[A-Z_]*}' "$plantillas"/*.template | sort -u | tr '\n' ' ')
for plantilla in "$plantillas"/*.template; do
  envsubst "$variables" <"$plantilla" >"$destino/$(basename "$plantilla" .template)"
done

exec nginx -c "$plantillas/nginx.conf"

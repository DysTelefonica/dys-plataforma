# expedientes-web
## Arranque rápido

```sh
export POSTGRES_PASSWORD="$(node -p "require('node:crypto').randomBytes(18).toString('base64url')")"
export SESSION_SECRET="$(node -p "require('node:crypto').randomBytes(32).toString('hex')")"
docker compose up   # desde apps/expedientes; app en http://localhost:8000
```

`POSTGRES_PASSWORD` y `SESSION_SECRET` son obligatorias y no tienen valor por defecto: sin ellas `docker compose` se niega a arrancar y nombra la que falta. Genere cada una con la orden de arriba (o con su gestor de secretos) y guárdelas solo en su entorno, nunca en el repositorio. Si ya existía un volumen `pgdata` creado con otra clave, la base conserva la anterior: bórrelo (`docker compose down -v`, solo datos sintéticos) o use esa clave.

El `compose.yml` local define `MIGRAR_REPLICA=1`: la entrada construye también la réplica de `expedientes_legacy` en esa base desechable. Sin esa variable solo migra el esquema `expedientes`.

Todas las bases desechables del proyecto (`compose.yml`, `pnpm --filter expedientes-web test` y `pnpm --filter expedientes-web uat`) se crean con el mismo locale que el ensayo: proveedor ICU y `es-ES`, fijado en `initdb` con `POSTGRES_INITDB_ARGS=--locale-provider=icu --icu-locale=es-ES` (así `template1` y toda base creada después lo heredan). Solo vale al crear el volumen: si ya tiene uno de antes, recréelo con `docker compose down -v` (borra los datos locales). El orden de los textos depende de ello, y las consultas no llevan `COLLATE`; `tests/orden-icu.test.ts` comprueba el locale de las bases de prueba.


```sh
export SEED_PASSWORD="$(node -p "require('node:crypto').randomBytes(18).toString('base64url')")"
export SEED_ADMIN_PASSWORD="$(node -p "require('node:crypto').randomBytes(18).toString('base64url')")"
docker compose exec -e ALLOW_DEV_SEED=1 -e SEED_PASSWORD -e SEED_ADMIN_PASSWORD app node dist/server/seed.js
```

En PowerShell: `$env:SEED_PASSWORD = node -p "require('node:crypto').randomBytes(18).toString('base64url')"` (y lo mismo para `SEED_ADMIN_PASSWORD`).


Las personas administradoras pueden «Ver como» / «Actuar como» otra persona desde `/admin/personas`; queda auditado con ambas identidades.

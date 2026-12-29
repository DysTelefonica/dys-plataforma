# expedientes-web

## Cómo se entra

Desplegada, la web cuelga de `/expedientes/`, detrás de la puerta, y se entra con el pase de la Lanzadera. Sin `LANZADERA_JWKS` la aplicación solo arranca con `NODE_ENV` igual a `development` o `test`, con un inicio de sesión provisional; sin `NODE_ENV` se trata como producción.

| Variable                 | Valor                                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------------------- |
| `LANZADERA_JWKS`         | JSON con las claves públicas de la Lanzadera. Obligatoria fuera de `development` y `test`.           |
| `SUPLANTACION_PERMITIDA` | `1` acepta que una persona administradora vea o actúe como otra. Por defecto, `0`.                   |
| `BASE_WEB`               | Solo al compilar: de dónde cuelga la web. Por defecto `/expedientes/`; `/` para servirla sin puerta. |

Para desarrollar, `NODE_ENV=development` con `DATABASE_URL` y `SESSION_SECRET`, y `pnpm dev`: la web queda en `http://localhost:5173/expedientes/`.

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

La siembra solo se ejecuta sobre una base sin usuarios ni datos copiados de Access: si ya hay alguno, se niega y no cambia nada, así que no se repite sobre la misma base.

En PowerShell: `$env:SEED_PASSWORD = node -p "require('node:crypto').randomBytes(18).toString('base64url')"` (y lo mismo para `SEED_ADMIN_PASSWORD`).

Las personas administradoras pueden «Ver como» / «Actuar como» otra persona desde `/admin/personas`; queda auditado con ambas identidades.

## Ayuda

La ayuda de la pantalla (el botón «?» de la cabecera) y el Centro de Ayuda (`/ayuda`, con la entrada «Ayuda» del menú lateral) usan `AyudaDrawer` y `CentroAyuda` de `@dys/ui`. Los artículos están en `src/web/ayuda/catalogo.ts`, con su prueba al lado. El perfil con el que se filtran es el de la persona vista, también durante «Ver como» y «Actuar como». Cuando el tablero de mejoras está activo, el bloque de soporte enlaza con `/desarrollo/tareas/expedientes`. Quien cambie una pantalla revisa sus artículos y renueva su marca con `pnpm check:ayuda -- --renovar expedientes <id-del-artículo>`; `pnpm check:ayuda`, desde la raíz, comprueba que ninguna ruta ni pantalla se quede sin artículo.

## Trasladar las respuestas del catálogo

```sh
node dist/server/catalogo-respaldo-cli.js trasladar <fichero.json>
```

Escribe las respuestas vigentes y los cierres en el formato que importa `servicios-comunes`. Solo lee la base (una transacción de solo lectura) y no pisa un fichero que ya exista; el fichero se crea con permiso 0600. Si alguna persona con respuestas o cierre no tiene `id_lanzadera` o tiene uno provisional (de 900001 a 900999), no escribe nada, termina con error y lista su número de `usuario` y el motivo. En pantalla solo salen recuentos, números de `usuario` y motivos.

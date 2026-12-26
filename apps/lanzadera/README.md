# lanzadera-web

## Arranque rápido

```sh
docker compose up -d --build            # migra al arrancar
docker compose run --rm alta-admin      # da de alta a la primera persona administradora (solo si no hay ninguna activa)
```

Antes hay que definir en el entorno `POSTGRES_PASSWORD`, `SESSION_SECRET` (32 caracteres o más) y los datos de la persona administradora (`LANZADERA_ADMIN_EMAIL`, `LANZADERA_ADMIN_NOMBRE` y `LANZADERA_ADMIN_PASSWORD`); sin las dos primeras, `docker compose` no arranca. En Windows, `scripts/preparar-entorno.ps1` los pide y los deja en un fichero local que git ignora.

Para tener además personas sintéticas: `docker compose exec -e ALLOW_DEV_SEED=1 -e SEED_CORREO_BASE -e SEED_PASSWORD -e SEED_ADMIN_PASSWORD app node dist/server/seed.js`, con esas tres variables definidas en el entorno. La siembra solo se ejecuta sobre una base sin usuarios: si ya hay alguno, se niega y no cambia nada.

Para desarrollar: Node 24 y pnpm (`corepack enable`), luego, en la raíz del monorepo, `pnpm install` y `pnpm --filter lanzadera-web dev`
(variables `DATABASE_URL` y `SESSION_SECRET`; migraciones con `MIGRAR_REPLICA=1 pnpm --filter lanzadera-web db:migrate`, solo en una base desechable; datos con `pnpm --filter lanzadera-web db:seed` y las variables de la siembra).

## Compilar y probar

Desde la raíz del monorepo:

```sh
pnpm --filter lanzadera-web check       # formato y estilo
pnpm --filter lanzadera-web typecheck
pnpm --filter lanzadera-web build
pnpm --filter lanzadera-web test        # necesita Docker: levanta y retira su propio PostgreSQL
pnpm --filter lanzadera-web uat         # navegador real, después de build; informe en uat/.resultados/informe.html
```

La documentación del proyecto está en un repositorio privado.

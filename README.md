# expedientes-web
## Arranque rápido

```sh
docker compose up   # http://localhost:8000
```

Datos de prueba sintéticos (se niega a ejecutarse sin `ALLOW_DEV_SEED=1`):

```sh
docker compose exec -e ALLOW_DEV_SEED=1 app node dist/server/seed.js
```


Las personas administradoras pueden «Ver como» / «Actuar como» otra persona desde `/admin/personas`; queda auditado con ambas identidades.

Para desarrollar: Node 24 y pnpm (`corepack enable`), luego `pnpm install` y `pnpm dev` (necesita `DATABASE_URL` y `SESSION_SECRET`; migraciones con `pnpm db:migrate`, datos con `ALLOW_DEV_SEED=1 pnpm db:seed`).

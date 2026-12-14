# lanzadera-web
## Arranque rápido

```sh
docker compose up -d                           # http://localhost:8000 (migra al arrancar)
docker compose exec -e ALLOW_DEV_SEED=1 app node dist/server/seed.js   # usuarios y aplicaciones sintéticos
```

Para desarrollar: Node 24 y pnpm (`corepack enable`), luego `pnpm install` y `pnpm dev`
(variables `DATABASE_URL` y `SESSION_SECRET`; migraciones con `pnpm db:migrate`, datos con `ALLOW_DEV_SEED=1 pnpm db:seed`).

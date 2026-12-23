# lanzadera-web
## Arranque rápido

```sh
docker compose up -d                           # (dirección del entorno) (migra al arrancar)
docker compose exec -e ALLOW_DEV_SEED=1 app node dist/server/seed.js   # usuarios y aplicaciones sintéticos
```

Para desarrollar: Node 24 y pnpm (`corepack enable`), luego, en la raíz del monorepo, `pnpm install` y `pnpm --filter lanzadera-web dev`
(variables `DATABASE_URL` y `SESSION_SECRET`; migraciones con `pnpm --filter lanzadera-web db:migrate`, datos con `ALLOW_DEV_SEED=1 pnpm --filter lanzadera-web db:seed`).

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

# expedientes-web
## Arranque rápido

```sh
docker compose up   # http://localhost:8000
```

El `compose.yml` local define `MIGRAR_REPLICA=1`: la entrada construye también la réplica de `expedientes_legacy` en esa base desechable. Sin esa variable solo migra el esquema `expedientes`.

Datos de prueba sintéticos (se niega a ejecutarse sin `ALLOW_DEV_SEED=1`):

```sh
docker compose exec -e ALLOW_DEV_SEED=1 app node dist/server/seed.js
```


Las personas administradoras pueden «Ver como» / «Actuar como» otra persona desde `/admin/personas`; queda auditado con ambas identidades.

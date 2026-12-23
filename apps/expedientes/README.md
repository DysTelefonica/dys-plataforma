# expedientes-web
## Arranque rápido

```sh
docker compose up   # desde apps/expedientes; (dirección del entorno)
```

El `compose.yml` local define `MIGRAR_REPLICA=1`: la entrada construye también la réplica de `expedientes_legacy` en esa base desechable. Sin esa variable solo migra el esquema `expedientes`.

Todas las bases desechables del proyecto (`compose.yml`, `pnpm --filter expedientes-web test` y `pnpm --filter expedientes-web uat`) se crean con el mismo locale que el ensayo: proveedor ICU y `es-ES`, fijado en `initdb` con `POSTGRES_INITDB_ARGS=--locale-provider=icu --icu-locale=es-ES` (así `template1` y toda base creada después lo heredan). Solo vale al crear el volumen: si ya tiene uno de antes, recréelo con `docker compose down -v` (borra los datos locales). El orden de los textos depende de ello, y las consultas no llevan `COLLATE`; `tests/orden-icu.test.ts` comprueba el locale de las bases de prueba.

Datos de prueba sintéticos (se niega a ejecutarse sin `ALLOW_DEV_SEED=1`):

```sh
docker compose exec -e ALLOW_DEV_SEED=1 app node dist/server/seed.js
```


Las personas administradoras pueden «Ver como» / «Actuar como» otra persona desde `/admin/personas`; queda auditado con ambas identidades.

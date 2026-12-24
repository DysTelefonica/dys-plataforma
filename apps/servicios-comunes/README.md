# servicios-comunes

Aplicación de desarrollo común a todas las aplicaciones del entorno. Esquema propio `desarrollo` en el PostgreSQL común. La web cuelga de `/desarrollo/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Instalar, probar y compilar

```sh
pnpm install              # en la raíz del monorepo
pnpm --filter servicios-comunes check
pnpm --filter servicios-comunes typecheck
pnpm --filter servicios-comunes test    # necesita Docker: levanta un postgres:16 desechable
pnpm --filter servicios-comunes build
```

`typecheck` y `build` compilan antes los paquetes que el servidor usa en ejecución (`@dys/almacen-ficheros`, `@dys/registro` y `@dys/identidad`); las pruebas los leen ya compilados, así que ejecute `typecheck` o `build` antes de `test` la primera vez.

## Configuración

| Variable                 | Significado                                                                                                                                                                                                                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`           | Obligatoria. Cadena de conexión de PostgreSQL.                                                                                                                                                                                                                                                                    |
| `APLICACIONES`           | Obligatoria. JSON: lista de `{ clave, nombre, permisoTramitador, healthz? }`. `clave` es la del pase (`^[a-z][a-z0-9-]{1,39}$`) y no se repite; `permisoTramitador` es uno de los permisos de `@dys/identidad`, sin valor por defecto; `healthz` es una URL http(s). Añadir una aplicación es añadir una entrada. |
| `LANZADERA_JWKS`         | JSON con las claves públicas con que la Lanzadera firma el pase. Sin ella se usa una identidad simulada, que solo existe con `NODE_ENV` igual a `development` o `test`: en cualquier otro caso el arranque falla.                                                                                                 |
| `NODE_ENV`               | Sin valor se trata como `production`.                                                                                                                                                                                                                                                                             |
| `SUPLANTACION_PERMITIDA` | `1` admite pases con suplantación; sigue sin permitirse escribir en modo «ver».                                                                                                                                                                                                                                   |
| `ALMACEN_DIR`            | Carpeta del almacén de ficheros.                                                                                                                                                                                                                                                                                  |
| `PORT`                   | Por defecto 8000.                                                                                                                                                                                                                                                                                                 |
| `APP_COMMIT`             | Versión que devuelve `GET /api/healthz`.                                                                                                                                                                                                                                                                          |

Un error de configuración nombra la variable y el motivo, nunca su valor.

## Detrás de la puerta

La aplicación no usa cookies: la puerta no se las pasa ni devuelve las que cree. Una escritura solo se acepta si viene del mismo origen: lo dice `Sec-Fetch-Site` o, si falta, `Origin` tiene que coincidir con el host de la petición, así que la puerta debe conservar `Host`. `GET /api/healthz` responde sin identidad.

## Base de datos

```sh
pnpm --filter servicios-comunes db:migrate
```

Solo toca el esquema `desarrollo`, con su propia tabla de migraciones dentro.

## Desarrollo local

```sh
pnpm --filter servicios-comunes dev    # servidor en :8000 y Vite; la web en /desarrollo/
```

## Imagen

```sh
docker build -f apps/servicios-comunes/Dockerfile --build-arg APP_COMMIT=<sha> .   # desde la raíz
```

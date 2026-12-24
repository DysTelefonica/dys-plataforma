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

| Variable                  | Significado                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`            | Obligatoria. Cadena de conexión de PostgreSQL.                                                                                                                                                                                                                                                                                                                                                                                                 |
| `APLICACIONES`            | Obligatoria. JSON: lista de `{ clave, nombre, permisoTramitador, repositorio, healthz? }`. `clave` es la del pase (`^[a-z][a-z0-9-]{1,39}$`) y no se repite; `repositorio` (`propietario/repo`, obligatorio) es el de las issues y PR de la aplicación si no se indica otro; `permisoTramitador` es uno de los permisos de `@dys/identidad`, sin valor por defecto; `healthz` es una URL http(s). Añadir una aplicación es añadir una entrada. |
| `LANZADERA_JWKS`          | JSON con las claves públicas con que la Lanzadera firma el pase. Sin ella se usa una identidad simulada, que solo existe con `NODE_ENV` igual a `development` o `test`: en cualquier otro caso el arranque falla.                                                                                                                                                                                                                              |
| `NODE_ENV`                | Sin valor se trata como `production`.                                                                                                                                                                                                                                                                                                                                                                                                          |
| `SUPLANTACION_PERMITIDA`  | `1` admite pases con suplantación; sigue sin permitirse escribir en modo «ver».                                                                                                                                                                                                                                                                                                                                                                |
| `DATOS_REALES_PERMITIDOS` | `0` o `1`; por defecto `0`. Si este entorno admite datos reales; `GET /api/me` lo devuelve como `datosReales` y la pantalla avisa allí donde se suben pantallazos.                                                                                                                                                                                                                                                                             |
| `ALMACEN_DIR`             | Carpeta del almacén de pantallazos. Obligatoria salvo con `NODE_ENV=test`.                                                                                                                                                                                                                                                                                                                                                                     |
| `TRUST_PROXY`             | Proxies de confianza para conocer la IP real (el límite del token la usa): un número de saltos o una lista de IP/CIDR separada por comas. Sin valor, no se confía en ninguno. La aplicación va detrás de una puerta: sin esto, todas las peticiones llegan con la IP de la puerta.                                                                                                                                                             |
| `PORT`                    | Por defecto 8000.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `APP_COMMIT`              | Versión que devuelve `GET /api/healthz`.                                                                                                                                                                                                                                                                                                                                                                                                       |

Un error de configuración nombra la variable y el motivo, nunca su valor.

## API del tablero

Todas bajo `/api`; los cuerpos están definidos en `src/shared/tablero.ts`. Sin papel (ni administrador general ni tramitador de alguna aplicación) todo es 403; una tarea de otra aplicación es 404. «Admin» es el administrador general; «tramitador», quien tiene el permiso de su aplicación.

| Método y ruta                                                                                      | Quién             | Respuestas                             |
| -------------------------------------------------------------------------------------------------- | ----------------- | -------------------------------------- |
| `GET /tareas?aplicacion=&columna=a,b&sinPr=true&solicitante=&resolutor=`                           | tramitador, admin | 200, 400, 404                          |
| `GET /tareas/:id`                                                                                  | tramitador, admin | 200, 404                               |
| `POST /tareas`                                                                                     | tramitador, admin | 201, 400, 404                          |
| `POST /tareas/:id/planificar`                                                                      | admin             | 200, 400, 403, 404, 409                |
| `POST /tareas/:id/descartar`                                                                       | admin             | 200, 400, 403, 404, 409                |
| `PUT /tareas/:id/fechas`                                                                           | admin             | 200, 400, 403, 404, 409                |
| `POST /tareas/:id/vinculos` (issue o PR; la primera issue da el paso a «En desarrollo»)            | admin             | 201, 400, 403, 404, 409, 422           |
| `POST /tareas/:id/vinculos` con `ronda` y `motivo` (añadir un enlace olvidado a una ronda cerrada) | admin             | 201, 400, 403, 404, 409                |
| `POST /tareas/:id/vinculos/:vid/quitar`                                                            | admin             | 200, 400, 403, 404, 409, 422           |
| `POST /tareas/:id/mover` (solo `desarrollo` → `prueba`)                                            | admin             | 200, 400, 403, 404, 409, 422           |
| `POST /tareas/:id/ficha` (nunca durante una suplantación)                                          | tramitador, admin | 200, 400, 403, 404, 409, 422           |
| `POST /tareas/:id/comentarios`                                                                     | tramitador, admin | 201, 400, 403, 404, 409                |
| `POST /tareas/:id/pantallazos` (una imagen PNG o JPEG por petición)                                | tramitador, admin | 201, 400, 403, 404, 409, 413, 415, 503 |
| `GET /tareas/:id/pantallazos/:pid`                                                                 | tramitador, admin | 200, 403, 404, 503                     |
| `GET /vinculos?repositorio=&numero=&tipo=` (de la issue o PR a las tareas)                         | tramitador, admin | 200, 400                               |
| `PUT /tareas/:id/personas` (`solicitantes` y/o `resolutores`; cada lista sustituye a la anterior)  | admin             | 200, 400, 403, 404, 409                |

`solicitantes` (de 1 a 10) y `resolutores` (de 0 a 10) son nombres escritos de hasta 100 caracteres, sin repetir aunque cambien las mayúsculas. Al crear, sin `solicitantes` es quien da de alta; el administrador los cambia en cualquier columna y cada cambio queda en el historial con el antes y el después (la auditoría no lleva nombres).

`solicitante` y `resolutor` (filtros de `GET /tareas`) son un nombre exacto, sin distinguir mayúsculas.

**Enlace olvidado en una ronda cerrada.** Una ronda con la ficha de prueba enviada no se cambia ni se quita nada. Si faltó una issue o PR, el administrador general puede **añadirla** enviando, además de `tipo`, `numero` y `repositorio`, `ronda` (el número de una ronda ya cerrada) y `motivo` (obligatorio, hasta 1000 caracteres; los dos van juntos o ninguno). La ronda sigue abierta → 409; una ronda que no existe → 404; ya vinculado en esa ronda → 409. No abre rondas ni mueve la tarea. El vínculo queda marcado (`motivoTarde` con el motivo en cada vínculo de las respuestas; `null` en los demás), el historial lo recoge como `vincular_tarde` y la auditoría como `tarea.vincular_tarde` (sin el motivo).

**Imágenes.** Al guardar un pantallazo se le quitan los metadatos sin tocar los píxeles ni añadir dependencias: en un JPEG se descartan los APPn salvo JFIF (APP0), el perfil ICC (APP2) y Adobe (APP14), los comentarios y todo lo que haya tras el final; si el EXIF llevaba una orientación distinta de la normal, se conserva en un EXIF mínimo que solo lleva ese dato. En un PNG se conservan solo `IHDR`, `PLTE`, `IDAT`, `IEND`, `tRNS`, `gAMA`, `cHRM`, `sRGB`, `iCCP`, `sBIT` y `pHYs`, y se descarta lo que haya tras `IEND`; se comprueban las longitudes y el CRC de cada bloque. Una imagen con la estructura rota (truncada, longitudes imposibles, CRC erróneo) es 415 con el motivo. Se guarda, se sirve y se cuenta (`bytes`) la imagen ya limpia. El tipo declarado (`Content-Type`) se compara sin distinguir mayúsculas.

**Textos.** Un título, nombre, descripción, comentario o motivo con caracteres de control de dirección (U+202A–202E, U+2066–2069, U+061C, U+200E, U+200F) o de ancho cero (U+200B, U+200C, U+2060–2064, U+FEFF) es 400; la unión de ancho cero (U+200D) solo vale entre dos emojis. Un cuerpo JSON por encima del límite es 413 con un mensaje genérico (los pantallazos, 413 con el suyo).

La versión desplegada se lee del `healthz` de la aplicación evaluada (3 s, sin seguir redirecciones, con el cuerpo acotado). Los pantallazos van a `ALMACEN_DIR`: hasta 10 en la propuesta y 10 más por ronda de prueba, de 5 MB cada uno.

## Detrás de la puerta

La aplicación no usa cookies: la puerta no se las pasa ni devuelve las que cree. Una escritura solo se acepta si viene del mismo origen: lo dice `Sec-Fetch-Site` o, si falta, `Origin` tiene que coincidir con el host de la petición, así que la puerta debe conservar `Host`; sin ninguna de las dos se rechaza con 403. `GET /api/healthz` responde sin identidad.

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

Al parar el contenedor (`SIGTERM`), el servidor deja de aceptar peticiones, termina las que están en curso, cierra la base y sale con 0. Si en 8 s no ha acabado, sale con 1, antes de que Docker lo mate a los 10.

## Clientes máquina

Las IA que usarán la API sin una persona. Cada una tiene su secreto y sus alcances: `leer` (ver), `actualizar` (vincular, pasar a prueba, comentar, subir pantallazos y cambiar quién resuelve) y `administrar` (además, crear, planificar, poner fechas, descartar y cambiar quién lo pide).

Los da de alta quien opera el servidor; ninguna ruta HTTP los crea ni les cambia los alcances. El secreto se imprime una sola vez; la base guarda su hash argon2. Caduca a los 90 días con `administrar` y a los 365 sin él. Cada alta, rotación y revocación queda anotada en `desarrollo.clientes_movimientos`, sin el secreto ni su hash.

```sh
pnpm --filter servicios-comunes clientes alta <client_id> "<nombre>" --alcances leer,actualizar [--autorizado-por "<quién>"]
pnpm --filter servicios-comunes clientes rotar <client_id>
pnpm --filter servicios-comunes clientes revocar <client_id>
pnpm --filter servicios-comunes clientes listar
# En la imagen (va compilado en dist/server):
docker exec <contenedor> node dist/server/clientes-cli.js listar
```

`administrar` exige `--autorizado-por`. Salida: 0 bien, 1 error, 2 uso incorrecto.

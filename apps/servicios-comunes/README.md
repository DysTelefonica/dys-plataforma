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

| Variable                  | Significado                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`            | Obligatoria. Cadena de conexión de PostgreSQL.                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `APLICACIONES`            | Obligatoria. JSON: lista de `{ clave, nombre, permisoTramitador, repositorio, healthz? }`. `clave` es la del pase (`^[a-z][a-z0-9-]{1,39}$`) y no se repite; `repositorio` (`propietario/repo`, obligatorio) es el de las issues y PR de la aplicación si no se indica otro; `permisoTramitador` es uno de los permisos de `@dys/identidad`, o una lista de la que basta con tener uno, sin valor por defecto; `healthz` es una URL http(s). Añadir una aplicación es añadir una entrada. |
| `LANZADERA_JWKS`          | JSON con las claves públicas con que la Lanzadera firma el pase. Sin ella se usa una identidad simulada, que solo existe con `NODE_ENV` igual a `development` o `test`: en cualquier otro caso el arranque falla.                                                                                                                                                                                                                                                                         |
| `NODE_ENV`                | Sin valor se trata como `production`.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `SUPLANTACION_PERMITIDA`  | `1` admite pases con suplantación; sigue sin permitirse escribir en modo «ver».                                                                                                                                                                                                                                                                                                                                                                                                           |
| `DATOS_REALES_PERMITIDOS` | `0` o `1`; por defecto `0`. Si este entorno admite datos reales; `GET /api/me` lo devuelve como `datosReales` y la pantalla avisa allí donde se suben pantallazos.                                                                                                                                                                                                                                                                                                                        |
| `ALMACEN_DIR`             | Carpeta del almacén de pantallazos. Obligatoria salvo con `NODE_ENV=test`.                                                                                                                                                                                                                                                                                                                                                                                                                |
| `TRUST_PROXY`             | Proxies de confianza para conocer la IP real (el límite del token la usa): un número de saltos o una lista de IP/CIDR separada por comas. Sin valor, no se confía en ninguno. La aplicación va detrás de una puerta: sin esto, todas las peticiones llegan con la IP de la puerta.                                                                                                                                                                                                        |
| `DESARROLLO_JWT_SECRET`   | Opcional, de 32 caracteres como mínimo. Firma los tokens de las máquinas (HS256). Sin él, la entrada de máquinas está apagada: `POST /api/token` responde 503 y cualquier `Bearer`, 401.                                                                                                                                                                                                                                                                                                  |
| `PORT`                    | Por defecto 8000.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `APP_COMMIT`              | Versión que devuelve `GET /api/healthz`.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

Un error de configuración nombra la variable y el motivo, nunca su valor.

## API del tablero

Todas bajo `/api`; los cuerpos están definidos en `src/shared/tablero.ts`. Sin papel (ni administrador general ni tramitador de alguna aplicación) todo es 403; una tarea de otra aplicación es 404. «Admin» es el administrador general; «tramitador», quien tiene el permiso de su aplicación.

| Método y ruta                                                                                                                 | Quién                                                                      | Respuestas                             |
| ----------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------- |
| `GET /tareas?aplicacion=&columna=a,b&sinPr=true&solicitante=&resolutor=`                                                      | tramitador, admin                                                          | 200, 400, 404                          |
| `GET /tareas/:id`                                                                                                             | tramitador, admin                                                          | 200, 404                               |
| `POST /tareas`                                                                                                                | tramitador, admin                                                          | 201, 400, 404                          |
| `POST /tareas/:id/planificar`                                                                                                 | admin                                                                      | 200, 400, 403, 404, 409                |
| `POST /tareas/:id/descartar`                                                                                                  | admin                                                                      | 200, 400, 403, 404, 409                |
| `PUT /tareas/:id/fechas`                                                                                                      | admin                                                                      | 200, 400, 403, 404, 409                |
| `POST /tareas/:id/vinculos` (issue o PR; en PR admite `commit` y `fechaUnion`; la primera issue da el paso a «En desarrollo») | admin                                                                      | 201, 400, 403, 404, 409, 422           |
| `POST /tareas/:id/vinculos` con `ronda` y `motivo` (añadir un enlace olvidado a una ronda cerrada)                            | admin, solo personas                                                       | 201, 400, 403, 404, 409                |
| `PATCH /tareas/:id/vinculos/:vid` (completar `commit` y/o `fechaUnion` en una PR ya vinculada de la ronda abierta)            | admin                                                                      | 200, 400, 403, 404, 409, 422           |
| `GET /aplicaciones/:clave/version` (commit desplegado de la aplicación; nunca expone su dirección `healthz`)                  | tramitador, admin                                                          | 200, 403, 404                          |
| `POST /tareas/:id/vinculos/:vid/quitar`                                                                                       | admin                                                                      | 200, 400, 403, 404, 409, 422           |
| `POST /tareas/:id/mover` (solo `desarrollo` → `prueba`)                                                                       | admin                                                                      | 200, 400, 403, 404, 409, 422           |
| `POST /tareas/:id/ficha` (nunca durante una suplantación; solo quien propuso la tarea o admin)                                | quien propuso, admin                                                       | 200, 400, 403, 404, 409, 422           |
| `POST /tareas/:id/comentarios`                                                                                                | tramitador, admin                                                          | 201, 400, 403, 404, 409                |
| `POST /tareas/:id/pantallazos` (una imagen PNG o JPEG por petición)                                                           | tramitador, admin                                                          | 201, 400, 403, 404, 409, 413, 415, 503 |
| `GET /tareas/:id/pantallazos/:pid`                                                                                            | tramitador, admin                                                          | 200, 403, 404, 503                     |
| `POST /tareas/:id/pantallazos/:pid/retirar` (con `motivo`; nunca una máquina ni suplantando)                                  | admin, solo personas                                                       | 200, 400, 403, 404, 409, 503           |
| `POST /tareas/:id/recolocar` (`de`, `a`, `motivo?`; nunca una máquina ni suplantando)                                         | admin, solo personas                                                       | 200, 400, 403, 404, 409                |
| `GET /vinculos?repositorio=&numero=&tipo=` (de la issue o PR a las tareas)                                                    | tramitador, admin                                                          | 200, 400                               |
| `PUT /tareas/:id` (`titulo`, `descripcion`, `pantalla` y `antes`, con los tres textos que vio quien edita; nunca una máquina) | quien propuso (en «Propuestas»), admin (salvo «Aprobadas» y «Descartadas») | 200, 400, 403, 404, 409                |
| `PUT /tareas/:id/personas` (`solicitantes` y/o `resolutores`; cada lista sustituye a la anterior)                             | admin                                                                      | 200, 400, 403, 404, 409                |
| `GET /informe?desde=&hasta=&aplicacion=a,b&nombres=true&trazabilidad=true`                                                    | tramitador, admin                                                          | 200, 400, 404                          |
| `GET /ordenes` (solo personas; una máquina, 403)                                                                              | cualquier persona                                                          | 200                                    |

`solicitantes` (de 1 a 10) y `resolutores` (de 0 a 10) son nombres escritos de hasta 100 caracteres, sin repetir aunque cambien las mayúsculas. Al crear, sin `solicitantes` es quien da de alta; el administrador los cambia en cualquier columna y cada cambio queda en el historial con el antes y el después (la auditoría no lleva nombres).

`solicitante` y `resolutor` (filtros de `GET /tareas`) son un nombre exacto, sin distinguir mayúsculas.

### Informe (`GET /api/informe`)

Las cifras de «lo hecho, lo que se hace y lo que falta» se calculan una sola vez, aquí. El CLI (`informe`, `panel`, `exportar`) y quien automatice un informe leen de esta ruta y no recalculan nada. Lo ve quien puede ver las tareas de las aplicaciones pedidas (una persona, las suyas; una máquina, con `leer`).

- Respuesta: `version: 1` del formato y el esquema de `src/shared/informe.ts` (Zod, documentado campo a campo). Añadir campos que no rompan lo anterior no cambia `version`; quitar, renombrar o cambiar un significado, sí.
- Consulta (objeto estricto, otro campo es 400): `desde` y `hasta` (`AAAA-MM-DD`, ambos incluidos; por defecto los últimos 30 días contando hoy; como mucho 731 días), `aplicacion` (claves separadas por comas; una que no se ve, 404), `nombres=true`, `trazabilidad=true`.
- Los días son los de Europe/Madrid y «hoy» sale del reloj inyectado de la aplicación (`ahora`).
- **Hecho**: aprobadas cuyo último ingreso en «Aprobadas» (la ficha de prueba aprobada o un salto de la administración) cae dentro del periodo (el día de ese ingreso, no el de la tarea); solo mientras siguen en «Aprobadas», igual que las descartadas. De las hechas, `hechasSinFicha` son las aprobadas por administración sin ficha aprobada. **Retrasada**: fecha prevista anterior a hoy y ni aprobada ni descartada (cuenta también en su columna). **En curso**: en desarrollo, para prueba o rechazadas. **Lo que falta**: planificadas (por fecha prevista) y propuestas (por antigüedad).
- Semanas de lunes a domingo, recortadas al periodo, con tareas creadas, aprobadas y descartadas y las pendientes al cierre; por aplicación y sumadas.
- Sin `nombres=true` no sale ningún nombre de persona (ni autores): `solicitantes`, `resolutores`, `porSolicitante` y `porResolutor` valen `null`. Sin `trazabilidad=true`, `vinculos` es `null`. Nunca salen descripciones, comentarios ni pantallazos.

**Quién envía la ficha.** La administración general, en cualquier tarea, y quien tramita la aplicación **solo si propuso la tarea con su cuenta**: la tabla `desarrollo.tareas` guarda en `autor_id` el identificador de la cuenta de quien la dio de alta (el del pase; con una suplantación en «actuar», el de la persona suplantada, como el nombre). Los nombres (`autor`, `solicitantes`) nunca deciden: dos personas con el mismo nombre no se confunden. Las tareas anteriores a esta regla (migración 0008, que solo añade la columna y no rellena nada) y las que dio de alta un cliente máquina tienen `autor_id` vacío: solo la administración general envía su ficha. Quien propuso y ya no tramita la aplicación tampoco puede. El resto de las personas de la aplicación recibe 403 con «Solo puede aprobarla o rechazarla quien la propuso o la administración general.» y no se cambia nada; quien no ve la tarea sigue recibiendo el 404 o el 403 de antes, y la suplantación y las máquinas, el 403 de siempre. La regla se comprueba otra vez con la tarea bloqueada. El identificador **nunca** sale al navegador ni al CLI: cada tarea del resumen y del detalle lleva `esMia` (cierto si quien pregunta es quien la propuso; siempre falso para una máquina) y `autorConocido` (falso si no consta la cuenta). En la pantalla, quien no puede enviar la ficha de una tarea en «Para prueba» ve, en la tarjeta y en el panel, en lugar del botón «Probar»: «La prueba quien la propuso: <autor>.», o «La prueba la hace la administración general.» si no consta quién la propuso.

**Aprobar exige una PR.** Enviar la ficha con «aprobada» exige al menos una PR vigente (no retirada) en la ronda que se prueba; las de rondas anteriores no cuentan, y vale también para la administración general. Se comprueba con la tarea bloqueada y antes de guardar nada: si falta, 422 («No se puede aprobar: la ronda que se prueba no tiene ninguna PR registrada. La administración tiene que registrarla, en el detalle de la tarea, con «Añadir issue o PR…». Hasta entonces usted puede rechazarla si algo no funciona.») y no cambia nada. «rechazada» no la exige, y el movimiento libre de la administración (`recolocar`) no cambia: puede llevar la tarea a «Aprobadas» sin ficha. La pantalla lo dice en la ficha antes de escribir y no deja enviar «Aprobar»; «Rechazar» sigue disponible.

**La ronda que se prueba.** La ficha lleva `ronda`, la que tenía delante quien probó. Si la tarea está ya en otra, 409 y no se guarda nada: nadie aprueba una ronda que no ha probado. Al subir un pantallazo, `?ronda=<número>` o `?ronda=propuesta` dice adónde debe ir; si ahora iría a otro sitio, 409. Sin ese dato, como lo sube el CLI, va a la ronda en prueba o, en las demás columnas, a la propuesta.

**Editar la propuesta.** `PUT /tareas/:id` con `{ "titulo", "descripcion", "pantalla", "antes": { "titulo", "descripcion", "pantalla" } }` (sin otros campos; los tres textos con los mismos límites y la misma validación que al crear, incluidos los caracteres invisibles; la pantalla puede ir vacía). Pueden editar quien propuso la tarea con su cuenta, **solo mientras está en «Propuestas»** y mientras siga tramitando la aplicación, y la administración general, en cualquier columna salvo «Aprobadas» y «Descartadas». Nunca una máquina (403 «Esta operación es solo para personas.», sean cuales sean sus alcances). La regla es una sola función (`puedeEditar`, en `reglas.ts`, junto a `puedeEnviarFicha`) y se aplica antes de mirar el cuerpo y otra vez con la tarea bloqueada. Quien no ve la tarea recibe el 404 o el 403 de siempre; otra persona, 403 «Solo puede editarla quien la propuso o la administración general.»; quien la propuso pero ya no está en «Propuestas», 409 «La tarea ya está en «X»: ya no se puede editar, pero puede añadir un comentario.»; la administración en una columna final, 409. Las tareas sin cuenta guardada (anteriores a la regla o dadas de alta por una máquina) solo las edita la administración. `antes` es lo que vio quien edita: si otra persona cambió entretanto el título, la descripción o la pantalla, 409 que lo dice («Otra persona ha cambiado el título mientras usted editaba. Vuelva a abrir la edición para ver el texto actual.») y no se pisa nada; un comentario o un pantallazo añadidos no cuentan, porque no se compara `actualizadaEn`. Si los tres textos son iguales a los vistos, 400, como `fechas` sin campos. Cada edición deja **un** movimiento `editar` (quién, cuándo y, si hay suplantación, quién actuaba) cuyo texto lleva, rotulado y entero, lo que había antes de cada texto que cambia («Título anterior: …», «Descripción anterior: …», «Pantalla anterior: …», con «(vacía)» si no había pantalla): 200 + 5000 + 200 y las etiquetas caben en los 6000 de `movimientos.texto`. La migración 0009 solo añade el tipo al CHECK. Suplantación: en «ver» nunca se escribe (403); en «actuar» (con `X-Confirmar-Actuar`) cuenta la cuenta de la persona suplantada, como al proponer —la administración general no se puede suplantar, el pase se rechaza—, y el historial dice quién actuaba. La pantalla ofrece «Editar la propuesta…» solo a quien puede, con un cuadro con los tres campos; el historial enseña lo anterior como texto plano, con los saltos de línea y desplazable. El CLI no lo ofrece. La auditoría (`tarea.editar`) dice qué textos cambiaron, nunca su contenido.

**Cambios a la vez (límite aceptado).** Si dos administradores cambian a la vez las personas o la fecha de una tarea, gana el último. El historial guarda los valores anteriores.

**Enlace olvidado en una ronda cerrada.** Una ronda con la ficha de prueba enviada no se cambia ni se quita nada. Si faltó una issue o PR, el administrador general —una persona, nunca una máquina, tenga los alcances que tenga (403)— puede **añadirla** enviando, además de `tipo`, `numero` y `repositorio`, `ronda` (el número de una ronda ya cerrada) y `motivo` (obligatorio, hasta 1000 caracteres; los dos van juntos o ninguno). La ronda sigue abierta → 409; una ronda que no existe → 404; ya vinculado en esa ronda → 409. No abre rondas ni mueve la tarea. El vínculo queda marcado (`motivoTarde` con el motivo en cada vínculo de las respuestas; `null` en los demás), el historial lo recoge como `vincular_tarde` y la auditoría como `tarea.vincular_tarde` (sin el motivo). La pantalla lo muestra como «Añadido después» y `desarrollo traza` y `ver` como «AÑADIDA DESPUÉS». El CLI no lo ofrece.

**Retirar un pantallazo subido por error.** Solo el administrador general, una persona y sin suplantar en ningún modo (una máquina, tenga los alcances que tenga, o quien tramita la aplicación: 403; una tarea que no ve: 404), con `motivo` obligatorio (hasta 1000 caracteres; `{ "motivo": "…" }`, sin otros campos). Vale en cualquier columna y también con la ronda cerrada. El fichero se borra de verdad del almacén —en la misma transacción, como último paso: si el borrado falla, no se retira nada (ni fila, ni historial, ni auditoría) y el pantallazo se sigue sirviendo; si la base falla después de borrar, el pantallazo deja de verse (404) sin figurar como retirado, y el registro lo dice con `pantallazo_sin_marcar` y los identificadores de la tarea y del pantallazo: repetir la retirada lo termina, porque borrar un fichero que ya no está no falla—. La fila se conserva con `retiradoEn` (el momento) para que siga ocupando su sitio y su número, y `GET /tareas/:id/pantallazos/:pid` pasa a responder 404 «El pantallazo se ha retirado.» sin consultar el almacén; las lecturas correctas llevan `cache-control: private, no-store`. Uno ya retirado es 409 sin cambios; uno inexistente o de otra tarea, 404; sin almacén o sin su carpeta, 503. Un pantallazo retirado no cuenta: ni en `numPantallazos`, ni en el límite de 10 al subir, de modo que se puede subir en su lugar el correcto. El historial lo recoge como `retirar_pantallazo` (con la ronda, o sin ella si es de la propuesta) con el texto `Motivo: …`, sin el nombre del fichero; la auditoría, como `tarea.retirar_pantallazo` con los identificadores y la ronda, nunca el motivo ni la clave del almacén. Las copias de seguridad anteriores conservan el fichero: el motivo no debe llevar los datos que se quieren retirar. La pantalla lo ofrece, con ese aviso, en el pantallazo ampliado y solo a quien puede hacerlo; el CLI no lo ofrece: `ver` cuenta y lista solo los pantallazos disponibles y dice cuántos están retirados, y `ver --descargar` los salta y dice cuántos omitió.

**Recolocar una tarea.** Solo la administración general, una persona y sin suplantar en ningún modo (una máquina, tenga los alcances que tenga, o quien tramita la aplicación: 403; una tarea que no ve: 404). `POST /tareas/:id/recolocar` con `{ "de": "<columna que vio quien lo pide>", "a": "<columna>", "motivo": "<opcional, hasta 1000 caracteres>" }` (sin otros campos) mueve la tarea de cualquier columna a cualquier otra, también fuera de «Aprobadas» y «Descartadas». Con la fila bloqueada: si la tarea ya no está en `de`, 409 y no se cambia nada; `a` igual que la columna actual, 409; una aplicación que ya no está configurada, 409. No se exige nada de lo que pide el paso normal: el servidor calcula lo que falta y responde la tarea con `avisos` (frases en castellano; `[]` si no falta nada) y los deja en el texto del movimiento `recolocar` (que lleva quién, cuándo, `de`, `a`, y la ronda si es de desarrollo o prueba). Avisa de: sin fecha prevista (a «Planificadas»); sin issue en la ronda abierta (a «En desarrollo»); sin PR en la ronda abierta, o versión desplegada sin configurar o sin poder leer (a «Para prueba»); la última ronda sin ficha aprobada (a «Aprobadas») o sin ficha (a «Rechazadas»).

**Rondas y saltos.** «En desarrollo» y «Para prueba» siempre tienen una ronda **abierta**: sin ficha y sin cerrar. Un salto a una de ellas sin ronda, o cuya última ronda está cerrada (por su ficha o por un salto), abre una nueva, vacía, y a «Para prueba» le guarda la versión que se lee y la fecha de realización si estaba vacía, como el paso normal; entre las dos columnas la ronda sigue abierta. Un salto que saca la tarea de ellas cierra la ronda abierta sin ficha: `cerrada: { en, motivo }` en la ronda del detalle (`«Cerrada al mover la tarea a «X».` y, si se dio, `Motivo: …`) y conserva sus vínculos, versión y pantallazos. Una ronda con su ficha no se toca nunca. Desde ese momento los pasos normales funcionan en la ronda nueva (vincular una issue o PR, pasar a prueba, enviar la ficha); una ronda cerrada por un salto cuenta como cerrada: no se le quitan vínculos y la administración puede añadirle uno olvidado como a cualquier ronda cerrada. No se borra nada.

**Aprobada sin ficha.** Una tarea en «Aprobadas» cuya última ronda no tiene ficha aprobada es `aprobadaSinFicha: true` (en el resumen y el detalle de la tarea y en cada tarea del informe): no es una prueba superada. El movimiento lo dice («Aprobada por administración, sin ficha.»), el informe la cuenta como hecha pero aparte (`hechasSinFicha`) y el CLI la muestra como «aprobada por administración, sin ficha».

**Mover desde la pantalla.** La administración general, en nombre propio, ve «Mover a…» en todas las tarjetas (también en «Aprobadas» y «Descartadas») y puede arrastrarlas, con el ratón o con el dedo, a cualquiera de las otras seis columnas; el ratón, el dedo y «Mover a…» abren el mismo diálogo. Con los campos de un paso normal rellenos se hace el paso normal y se validan (un número de issue mal escrito es un error, no un salto). Con esos campos vacíos, o en un destino que no es un paso normal, el diálogo dice de dónde a dónde, enseña en una nota ámbar lo que falta (calculado con lo que ya hay en pantalla; la lista definitiva es la del servidor), deja escribir un motivo opcional y confirma con «Mover sin esos datos»; al terminar, el aviso dice cuántas cosas faltaban. Si otra persona la movió antes (409), se muestra el motivo del servidor y se refresca el tablero. Desde «Para prueba» la primera vía para aprobar o rechazar sigue siendo la ficha. Suplantando, en cualquier modo, no hay movimiento libre. Una tarea aprobada sin ficha lleva la etiqueta «Aprobada por administración, sin ficha» en la tarjeta y en el panel, y una ronda cerrada al sacar la tarea de «En desarrollo» o «Para prueba» enseña cuándo y por qué. El último motivo de rechazo solo se enseña en «Rechazadas», «En desarrollo» y «Para prueba».

**Imágenes.** Al guardar un pantallazo se le quitan los metadatos sin tocar los píxeles ni añadir dependencias: en un JPEG se descartan los APPn salvo JFIF (APP0), el perfil ICC (APP2) y Adobe (APP14), los comentarios y todo lo que haya tras el final; si el EXIF llevaba una orientación distinta de la normal, se conserva en un EXIF mínimo que solo lleva ese dato. En un PNG se conservan solo `IHDR`, `PLTE`, `IDAT`, `IEND`, `tRNS`, `gAMA`, `cHRM`, `sRGB`, `iCCP`, `sBIT` y `pHYs`, y se descarta lo que haya tras `IEND`; se comprueban las longitudes y el CRC de cada bloque. Una imagen con la estructura rota (truncada, longitudes imposibles, CRC erróneo) es 415 con el motivo. Se guarda, se sirve y se cuenta (`bytes`) la imagen ya limpia. El tipo declarado (`Content-Type`) se compara sin distinguir mayúsculas.

**Textos.** Un título, nombre, descripción, comentario o motivo con caracteres de control de dirección (U+202A–202E, U+2066–2069, U+061C, U+200E, U+200F) o de ancho cero (U+200B, U+200C, U+2060–2064, U+FEFF) es 400; la unión de ancho cero (U+200D) solo vale entre dos emojis. Un cuerpo JSON por encima del límite es 413 con un mensaje genérico (los pantallazos, 413 con el suyo).

La versión desplegada se lee del `healthz` de la aplicación evaluada (3 s, sin seguir redirecciones, con el cuerpo acotado). Los pantallazos van a `ALMACEN_DIR`: hasta 10 en la propuesta y 10 más por ronda de prueba, de 5 MB cada uno.

### Órdenes (`GET /api/ordenes`)

Las órdenes que el tablero ofrece a un programa de línea de órdenes común, para que no lleve una copia de ellas. Formato `version: 1` (contrato en `src/shared/ordenes.ts`). Cada orden dice su nombre, una frase que la explica, cuándo usarla, su parte (`tareas`, `vinculos`, `aprobar`, `catalogo` o `informes`), si lee o cambia, si pide el «sí» fuerte de la persona (aprobar o rechazar con la ficha, retirar un pantallazo, mover a «Aprobadas» o «Rechazadas» con el movimiento libre), su método y ruta, sus datos (dónde van, si son obligatorios, límites y valores cerrados), un ejemplo con datos inventados y las órdenes que suelen venir después. Los límites y los valores cerrados se leen de los esquemas de `src/shared/` que ya validan las rutas: no se copian.

Solo trae lo que quien pregunta puede hacer ahora, decidido con las reglas de `reglas.ts` y las del catálogo; viendo como otra persona («ver»), solo leer. Es una ayuda para descubrir, no un permiso: cada ruta sigue decidiendo en cada petición, y que una tarea concreta admita la orden (por ejemplo, haberla propuesto) solo se sabe al ejecutarla. Es solo para personas: una máquina recibe 403. Nunca lleva textos de la base de datos.

La prueba `tests/ordenes.test.ts` falla si lo declarado y lo que admite el servidor no coinciden: toda ruta de `/api` tiene una orden o consta como excepción con su motivo, cada ejemplo se envía a la aplicación real, y para cada perfil toda orden ofrecida se admite y toda no ofrecida se rechaza.

## Detrás de la puerta

La aplicación no usa cookies: la puerta no se las pasa ni devuelve las que cree. Una escritura solo se acepta si viene del mismo origen: lo dice `Sec-Fetch-Site` o, si falta, `Origin` tiene que coincidir con el host de la petición, así que la puerta debe conservar `Host`; sin ninguna de las dos se rechaza con 403. `GET /api/healthz` responde sin identidad. También sin identidad (es código público) se sirven `GET`/`HEAD /descargas/dys/version.json` y `/descargas/dys/dys.cjs` —`/desarrollo/descargas/dys/…` tras la puerta—, desde `dist/cli` (`src/server/descargas.ts`): solo esos dos nombres fijos, con `cache-control: no-cache` y `x-content-type-options: nosniff`; cualquier otro nombre bajo `/descargas/` (también con `..` o codificado) es 404, y si no se ha ejecutado `cli:build` (desarrollo) ambos son 404 y la aplicación arranca igual. La imagen los lleva porque ya copia `dist` entero.

## Base de datos

```sh
pnpm --filter servicios-comunes db:migrate
```

Solo toca el esquema `desarrollo`, con su propia tabla de migraciones dentro.

## Desarrollo local

```sh
pnpm --filter servicios-comunes dev    # servidor en :8000 y Vite; la web en /desarrollo/
```

## Direcciones de la web

Las demás aplicaciones pueden enlazar a estas, que no cambian. `<clave>` es la de la aplicación en el pase.

| Dirección                                 | Qué abre                                                                                                                |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `/desarrollo/`                            | El tablero, con la última aplicación elegida.                                                                           |
| `/desarrollo/tareas/<clave>`              | El tablero de esa aplicación. A quien no la tramita le dice que no tiene acceso; no enseña otra ni cambia la recordada. |
| `/desarrollo/catalogo`                    | Los catálogos de funciones que la persona puede responder.                                                              |
| `/desarrollo/catalogo/<clave>`            | El catálogo de esa aplicación. A quien no entra en ella le dice que no tiene acceso o que no hay catálogo.              |
| `/desarrollo/catalogo/<clave>/resultados` | Sus resultados, solo para el administrador general.                                                                     |
| `/desarrollo/ayuda`                       | La ayuda completa de la aplicación, para cualquiera que entre.                                                          |

## Cabecera, menú y suplantación

La pantalla usa el marco común de `paquetes/ui` (`src/web/marco.tsx`): la misma cabecera que las demás aplicaciones, con el botón para cambiar de aplicación, el menú lateral y, en una suplantación, la franja común de «Ver como» / «Actuar como». No hay campana propia: la aplicación no tiene avisos, y la de la cabecera común sale vacía.

- **Menú.** Solo las secciones de esta aplicación; las demás aplicaciones se cambian desde el botón de la cabecera. «Tareas» (`/desarrollo/`) lo ve el administrador general o quien tramita al menos una aplicación (`GET /api/me`); «Catálogo de funciones» (`/desarrollo/catalogo`), quien tiene al menos un catálogo (`GET /api/catalogos`). «Ayuda» (`/desarrollo/ayuda`) la ve cualquiera que entre. Los resultados del catálogo no son una sección: siguen tras su botón. Mostrar una sección no autoriza nada: el servidor decide cada petición. Quien no tiene ninguna ve la explicación de que no tiene acceso.
- **Aplicaciones del botón.** Las pide la propia página a `GET /api/marco`, en la raíz del mismo dominio (la Lanzadera), con la función `consultarMarco` de `@dys/ui/marco`. Si no contesta en 3 segundos, falla o responde algo inválido, la cabecera enseña la marca y «Volver a la Lanzadera», el menú conserva sus secciones y no hay ningún aviso: la página no depende de esa respuesta. En una suplantación, la Lanzadera contesta por la persona vista.
- **Suplantación.** La franja común dice a quién se ve o como quién se actúa y enlaza a la Lanzadera, donde se sale; la nota de la pantalla conserva las reglas propias del tablero y del catálogo y dice quién ha entrado. La cabecera no cambia la contraseña ni cierra la sesión: es de la Lanzadera.
- **Alturas.** La cabecera (y la franja) se quedan arriba. Lo que se ancla a la ventana, como el panel de una tarea y el panel de control del catálogo, descuenta su altura con `--tope` (`styles.css`).
- **Pruebas.** Las de la web (`AJUSTES_WEB`, en `vitest.web.config.ts`) fijan `BASE_URL` a `/desarrollo/`, como `vite.config.ts`, para que las direcciones que pintan sean las reales. La UAT (`uat/vista-marco.spec.ts`) pide a la puerta de pruebas `/api/marco` como la Lanzadera y simula con Playwright que no está, falla, es inválida o tarda.

## Ayuda

La ayuda es la común de las aplicaciones web (`AyudaDrawer` y `CentroAyuda` de `@dys/ui`): el botón «?» de la cabecera abre la de la pantalla, y «Ayuda» en el menú abre la página completa. Los artículos están en `src/web/ayuda/catalogo.ts` y salen según el perfil de la persona vista (`admin`, `tramitador` o `ninguno`, de `permisos.ts`). Una pantalla nueva, o un botón, filtro o permiso que cambia, corrige su artículo en la misma PR. Las direcciones de la web están en `src/web/rutas.ts` y `catalogo.test.ts` comprueba que cada una tiene artículo. El bloque de soporte enlaza con `tareas/servicios-comunes` si esta aplicación está en `APLICACIONES` y, si no, con la portada del tablero.

## Catálogo de funciones

`catalogo/<clave>.json` lista las funciones de una aplicación tal como las ve quien la usa. Se genera fuera de este repositorio: no se edita a mano. `src/shared/catalogo.ts` es su esquema, estricto. Añadir una aplicación es añadir su fichero, con el nombre de su clave en el pase; no hay nada más que configurar. Un fichero que no es válido no deja arrancar; sin ninguno, el servicio arranca y la pantalla dice que no hay catálogos.

Responde cualquier persona que entre en la aplicación, aunque no tenga papel en el tablero. Una aplicación a la que no entra responde 404, igual que una que no existe. Las máquinas no leen ni responden (403).

| Método y ruta                                          | Qué hace                                                                                               |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `GET /api/catalogos`                                   | Los catálogos de la persona, con cuántas funciones ha respondido.                                      |
| `GET /api/catalogos/:aplicacion`                       | El cuestionario y sus respuestas.                                                                      |
| `PUT /api/catalogos/:aplicacion/respuestas/:funcionId` | `{ decision, comentario }`: `queda`, `depreca`, `nose` o `null`. Sin decisión ni comentario, la quita. |
| `PUT /api/catalogos/:aplicacion/terminado`             | `{ terminado }`: marca o desmarca «He terminado».                                                      |
| `GET /api/catalogos/:aplicacion/resultados`            | Solo administrador general: progreso de quien ha participado, cuentas por función y comentarios.       |
| `GET /api/catalogos/:aplicacion/resultados.xlsx`       | Solo administrador general: una fila por persona y función respondida, con un aviso arriba.            |

La pantalla está en `/desarrollo/catalogo` (con un solo catálogo lo abre; con varios, los lista) y en `/desarrollo/catalogo/<clave>`; los resultados, en `/desarrollo/catalogo/<clave>/resultados`. No hay botón de guardar: cada respuesta se guarda sola. Con «Actuar como» no pide confirmación por respuesta; un aviso fijo dice en nombre de quién se responde.

Una respuesta que se deja en blanco ya no cuenta ni se enseña, pero lo que había no se pierde: queda en `desarrollo.catalogo_respuestas_quitadas`, con la persona, la función, la decisión, el comentario y los dos momentos. Lo mismo al cambiarla: siempre que cambia la decisión y, si solo cambia el comentario, cuando el anterior llevaba al menos un minuto guardado. Un comentario que cambia antes se toma por el mismo que se sigue escribiendo, porque la pantalla guarda en cada pausa; por eso, de dos comentarios distintos escritos en menos de un minuto, por ejemplo desde dos ventanas, solo queda el último. Solo se añaden filas, y ninguna ruta la lee.

Lo respondido con «Actuar como» queda además en `desarrollo.catalogo_suplantaciones`, con las dos personas.

## Imagen

```sh
docker build -f apps/servicios-comunes/Dockerfile --build-arg APP_COMMIT=<sha> .   # desde la raíz
```

La publica `servicios-comunes-image`, solo a mano y desde `main`, como `ghcr.io/dystelefonica/servicios-comunes-web:sha-<sha corto>`. No hay etiqueta que se mueva: para actualizar una máquina se cambia el `sha-`.

Al parar el contenedor (`SIGTERM`), el servidor deja de aceptar peticiones, termina las que están en curso, cierra la base y sale con 0. Si en 8 s no ha acabado, sale con 1, antes de que Docker lo mate a los 10.

## Entrada de máquinas

Para que una IA use la API sin una persona. Independiente del pase: nunca se mezclan, y si una petición trae un pase y un `Bearer` a la vez se rechaza con 401.

| Método y ruta         | Quién                | Respuestas                                                                                                        |
| --------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `POST /api/token`     | cualquiera, sin pase | 200, 400, 401, 429 (con `Retry-After`), 503 (entrada apagada)                                                     |
| `GET /api/yo-maquina` | máquinas             | 200 con `clientId`, `nombre`, `alcances`, `secretoCaducaEn` y las aplicaciones (`clave`, `nombre`, `repositorio`) |

`POST /api/token` recibe `{ "client_id", "client_secret" }` y devuelve un JWT HS256 de 15 minutos (`iss`, `aud`, `sub`, `iat`, `exp`, `scope` y `sv`, la versión del secreto) que se usa como `Authorization: Bearer <token>` (el esquema no distingue mayúsculas). Cada petición vuelve a leer el cliente: rotar el secreto, revocarlo, que caduque o que cambien sus alcances invalida los tokens ya emitidos en la siguiente llamada. `/api/me` y cualquier ruta que no sea del tablero no admiten un `Bearer` (401).

**Rechazos del token.** Cliente inexistente, secreto erróneo, cliente revocado y secreto caducado dan la misma respuesta (401) y el mismo trabajo de argon2 (siempre una verificación); el motivo solo va al registro.

**Límite de frecuencia.** En memoria de cada proceso (con varias réplicas, el límite efectivo es el de una por su número) y siempre **antes** de cualquier trabajo de argon2. Cada orden del CLI pide un token y una empresa entera puede salir por una sola IP, así que lo que se limita es el _fallo_, no el uso; ventanas fijas de 60 s que acaban solas:

| Tope               | Cuenta                                  | Máximo por ventana |
| ------------------ | --------------------------------------- | ------------------ |
| Fallos por IP      | intentos que no acaban en token         | 20                 |
| Fallos por cliente | intentos que no acaban en token         | 30                 |
| Trabajo por IP     | todo intento admitido, salga bien o mal | 300                |

- **Los aciertos no gastan la cuota de fallos**: el intento reserva su plaza al admitirse y la devuelve si sale bien. También la devuelve si falla la base, que no es culpa del cliente. Por eso, además, las peticiones simultáneas se cuentan antes de terminar: con 1 000 a la vez no pasan más de los topes aunque ninguna haya acabado (y alguna petición legítima en ese pico recibe 429 y repite).
- **Trabajo por IP (300 por minuto)** es el tope generoso del coste total: unas 5 verificaciones por segundo, del orden de una quinta parte de un núcleo, y 15 veces lo que usa una persona con el CLI. Cubre a una IP que acierta o falla sin parar. Cuenta también los intentos que no llegan a argon2: un cuerpo mal formado (400) o un fallo de la base.
- **Nadie deja sin token a otro**: el tope de IP (20) es menor que el del cliente (30), así que una IP sola agota el suyo antes de gastar el del cliente. Repartido entre varias IP, el bloqueo del cliente dura, como mucho, lo que queda de una ventana (60 s). Y una IP que ya entró con ese cliente en los últimos 30 minutos no se ve frenada por la cuota de fallos del cliente (quien no tiene el secreto no puede estar en esa lista): solo una IP nueva espera.
- Pasado un tope, 429 con `Retry-After`. Los intentos rechazados no cuentan, así que insistir no alarga el bloqueo; un intento frenado por un tope no gasta cuota de los demás. Las IPv6 se agrupan por /64. Como mucho 10 000 claves por tabla (descarta las vencidas y después la más antigua; perder una cuenta solo da margen). Hace falta `TRUST_PROXY` para que la IP sea la del cliente y no la de la puerta; si no, todas comparten los topes de la puerta. Detrás de un proxy y de la puerta, `TRUST_PROXY=2` es condición para instalar.

**Límites conocidos y aceptados:**

- Quien comparte IP con las máquinas puede agotar los fallos de esa IP (20 por minuto) y dejarlas sin token nuevo mientras insista. Los tokens ya emitidos siguen valiendo hasta que caducan (15 minutos).
- El trabajo de argon2 se limita por IP, no por proceso: muchas IP a la vez suman.

**Alcances** (los de la fila del cliente, no los del token):

| Acción                                                             | `leer` | `actualizar` | `administrar` |
| ------------------------------------------------------------------ | ------ | ------------ | ------------- |
| Ver tareas, detalle, pantallazos y buscar por issue o PR           | sí     | —            | —             |
| Vincular y desvincular issues y PR, pasar a «Para prueba»          | —      | sí           | sí            |
| Comentar, subir pantallazos, cambiar `resolutores`                 | —      | sí           | sí            |
| Crear, planificar, poner fechas, descartar, cambiar `solicitantes` | —      | —            | sí            |
| Enviar la ficha de prueba                                          | nunca  | nunca        | nunca         |
| Retirar un pantallazo                                              | nunca  | nunca        | nunca         |
| Recolocar una tarea a cualquier columna                            | nunca  | nunca        | nunca         |

`administrar` incluye lo de `actualizar`, pero no `leer`. Sin el alcance, 403 antes de mirar la tarea (no sirve para averiguar qué ids existen); con él, una tarea que no existe es 404. Sin `leer`, una escritura correcta devuelve solo `{ id, codigo }` y un conflicto (409, 422) no dice en qué estado está la tarea. Una máquina que crea una tarea tiene que enviar `solicitantes`. Todo lo que hace consta como «IA · <nombre del cliente>»; el `autor` que envíe se ignora.

### Clientes

Los da de alta quien opera el servidor; ninguna ruta HTTP los crea ni les cambia los alcances. El secreto se imprime una sola vez; la base guarda su hash argon2. Caduca a los 90 días con `administrar` y a los 365 sin él. Cada alta, rotación y revocación queda anotada en `desarrollo.clientes_movimientos`, sin el secreto ni su hash. Límite conocido: consta qué se hizo, cuándo y quién autorizó el alta, pero no quién ejecutó la orden; en el servidor solo entra quien lo administra.

```sh
pnpm --filter servicios-comunes clientes alta <client_id> "<nombre>" --alcances leer,actualizar [--autorizado-por "<quién>"]
pnpm --filter servicios-comunes clientes rotar <client_id>
pnpm --filter servicios-comunes clientes revocar <client_id>
pnpm --filter servicios-comunes clientes listar
# En la imagen (va compilado en dist/server):
docker exec <contenedor> node dist/server/clientes-cli.js listar
```

`administrar` exige `--autorizado-por`. Salida: 0 bien, 1 error, 2 uso incorrecto.

### Importar respuestas del catálogo

Traslada a este servicio las respuestas de un catálogo dadas en otra aplicación. Sin `--aplicar` hace todas las comprobaciones y cuenta lo que importaría, pero no escribe nada.

```sh
pnpm --filter servicios-comunes importar-catalogo <aplicacion> --respuestas <fichero> --personas <fichero> [--aplicar]
# En la imagen:
docker exec <contenedor> node dist/server/catalogo-importar-cli.js <aplicacion> --respuestas <fichero> --personas <fichero>
```

Salida: 0 bien, 1 error o importación rechazada, 2 uso incorrecto. Los argumentos y los ficheros se validan antes de abrir la base. Todo es estricto: un campo de más es un error. La salida solo lleva cuentas, números de `usuario`, ids de función y motivos, nunca nombres, correos ni comentarios.

Fichero de respuestas (`--respuestas`; las fechas, en ISO 8601):

```json
{
  "formato": 1,
  "aplicacion": "alfa",
  "exportadoEn": "2027-01-09T00:00:00.000Z",
  "personas": [
    {
      "usuario": 1,
      "nombre": "Persona Prueba01",
      "email": "prueba01@example.invalid",
      "idLanzadera": "1001",
      "terminado": { "version": "2027-001", "en": "2027-01-06T10:00:00.000Z" },
      "respuestas": [
        {
          "funcionId": "INV-001",
          "decision": "queda",
          "comentario": "",
          "version": "2027-001",
          "actualizadaEn": "2027-01-05T10:00:00.000Z"
        }
      ]
    }
  ]
}
```

`usuario` es el número de la persona en la aplicación de origen; `terminado` y `decision` pueden ser `null`. Fichero de personas (`--personas`): los identificadores y correos que existen hoy en el servicio de identidad. Un identificador repetido lo invalida.

```json
{ "formato": 1, "personas": [{ "id": "1001", "email": "prueba01@example.invalid" }] }
```

- Solo cuentan las personas con respuestas o con cierre. Una se **resuelve** si su `idLanzadera` es un número canónico (`^[1-9]\d*$`), no está entre 900001 y 900999 (identificadores provisionales de cuentas de prueba), existe en el fichero de personas con el mismo correo (sin distinguir mayúsculas ni espacios de alrededor) y ninguna otra persona del fichero de respuestas lo repite. Si **alguien** no se resuelve, no se importa nada, a nadie: se dice cuántas y el `usuario` de cada una con su motivo.
- La `aplicacion` del fichero debe ser la indicada y tener catálogo cargado; cada `funcionId` debe existir en él; no puede repetirse un `usuario` ni una función de una persona; toda respuesta lleva decisión o comentario; el comentario, hasta 2000 caracteres y sin caracteres de control. El comentario se guarda tal cual, sin recortarlo.
- Una sola transacción, con la tabla de participantes bloqueada para que ningún guardado se cuele. A quien aún no participa se le crea su participación, su cierre y sus respuestas (decisión, comentario, versión y fecha del fichero). De quien ya participa tiene que estar todo igual en la base (cierre y cada respuesta, campo a campo); si algo difiere o falta, se para todo y se dice el `usuario`. Las respuestas de más que ya hay en la base no molestan. Nunca se modifica ni se quita nada.
- Antes de confirmar se vuelve a leer lo escrito y se compara con el fichero; si no coincide, se deshace.

## Token personal (pase `v: 2`)

Una persona puede usar el tablero con un token que crea en la Lanzadera (con `dys`, por ejemplo). La puerta comprueba el token y entrega a la aplicación el pase de la persona con la marca `token: { id, nombre, ambitos }`; el valor del token nunca llega aquí. La aplicación lo admite (`admiteTokens` en `src/server/identidad.ts`) y en cada petición aplica los ámbitos del token **y** lo que puede la persona: nunca más de lo que ella puede. Un pase de token no lleva suplantación.

Los ámbitos son `tablero.<parte>:<nivel>`, con las partes `tareas`, `vinculos`, `aprobar`, `catalogo` e `informes` y los niveles `leer` y `cambiar` (`cambiar` incluye `leer`). El ámbito de cada ruta sale de la declaración de órdenes (`TODAS_LAS_ORDENES`, en `src/server/ordenes.ts`: método y ruta → parte y nivel), no de una segunda lista; `src/server/ambitos.ts` es lo único que lo comprueba, antes de mirar ninguna tarea.

| Caso con el pase de un token                                                                                                                                  | Respuesta                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Ruta de `/api` sin orden declarada (también una que no existe). Quedan libres `GET /api/ordenes`, `GET /api/me`, `GET /api/confirmaciones/:id` y las públicas | 403 `{ error }`                                                                                                             |
| Falta el ámbito de la orden                                                                                                                                   | 403 `{ error, codigo: "token_sin_ambito", ambito: "tablero.<parte>:<nivel>" }`, exista o no la tarea                        |
| Lo delicado: enviar la ficha, retirar un pantallazo y el movimiento libre a «Aprobadas» o «Rechazadas» (`confirmacionFuerte`), con ámbito y permisos          | 202 `{ codigo: "confirmacion_pendiente", error, confirmacion: { id, estado: "pendiente", texto, caducaEn } }`, sin ejecutar |
| Lo que la persona no puede                                                                                                                                    | Lo de siempre (403 o 404): el ámbito no le da más y no se guarda ninguna confirmación pendiente                             |

- **Movimiento libre.** `POST /api/tareas/:id/recolocar` son dos órdenes (`recolocar-tarea`, `tareas:cambiar`, y `recolocar-a-resolucion`, `aprobar:cambiar` y delicada). Se decide con el cuerpo, ya leído, pero antes de tocar nada: por los valores cerrados de `a` que declara cada orden. Con un cuerpo que no encaja en ninguna, hace falta el ámbito de la que no es delicada y la ruta responde su 400.
- **`HEAD`** hace lo que su `GET`.
- **`GET /api/ordenes`** da todo lo que ese token puede pedir ahora (incluidas las órdenes con `confirmacionFuerte: true` cuando el token tiene su ámbito y la persona permiso).
- **Confirmación de operaciones delicadas (`desarrollo.confirmaciones_pendientes`, migración `0011_confirmaciones_pendientes`).** Cuando un token pide una de las tres operaciones delicadas (`recolocar-a-resolucion`, `enviar-ficha` o `retirar-pantallazo`), el servidor valida primero ámbito, permisos, cuerpo y precondiciones; si todo vale, no ejecuta el cambio y guarda una confirmación pendiente válida durante 30 minutos con un resumen redactado por el servidor (código y título de la tarea, acción real y «mediante su asistente «…»», nunca textos libres enviados por el cliente) y responde `202 Accepted` con `Cache-Control: no-store`. Repetir la misma petición mientras siga pendiente y vigente devuelve la misma confirmación sin duplicarla.
  - `GET /api/confirmaciones`: solo sesión web en nombre propio (sin token, sin máquina y sin suplantación; 403 en otro caso). Devuelve `{ confirmaciones: [{ id, aplicacion: "tablero", tareaId, texto, creadoEn, caducaEn }] }` con `Cache-Control: no-store`.
  - `GET /api/confirmaciones/:id`: sesión web en nombre propio o token personal de la misma persona (nunca máquina ni suplantación; 404 si no existe o es de otra persona). Devuelve `{ id, estado, texto, caducaEn, resueltoEn }` (con `estado: "caducada"` si ya venció) y `Cache-Control: no-store`.
  - `POST /api/confirmaciones/:id/confirmar` y `POST /api/confirmaciones/:id/rechazar`: estrictamente sesión web en nombre propio con comprobación de mismo origen (403 para cualquier token personal, máquina o suplantación). Bloquea la fila con `FOR UPDATE`: ya resuelta → 409 `confirmacion_resuelta`; caducada → marca `caducada` y responde 410 `confirmacion_caducada`; rechazar → marca `rechazada` sin tocar la tarea y responde 200; confirmar → vuelve a comprobar permisos y precondiciones con la tarea bloqueada y ejecuta el cambio exacto en la misma transacción anotando el asistente en el historial (`token_id` y `token_nombre`). Si la tarea cambió entretanto (404/409/422) marca `obsoleta` sin tocar la tarea y responde 409 `confirmacion_obsoleta`; si perdió permisos, marca `obsoleta` y responde 403.
- **Mismo origen.** Un pase de token verificado no necesita `Origin` ni `Sec-Fetch-Site` si la petición no trae cabecera `cookie`; con cookie, la regla de siempre. Un pase de la persona en la web, sin marca de token, sigue necesitándolos.
- **Historial.** El movimiento guarda el número y el nombre del token (`desarrollo.movimientos.token_id` y `token_nombre`, migración `0010_asistente`, solo añade; en lo anterior quedan vacías). La API solo da el nombre, como `asistente` y solo si lo hay; la pantalla lo pinta como texto: «Persona Prueba01, mediante su asistente «PC de casa»».
- **Registro.** Nunca lleva el nombre ni los ámbitos del token ni textos libres. La auditoría de las tareas y de las confirmaciones lleva su número como `asistente_id` (el registro oculta toda clave que se llame «token»).
- **Los clientes máquina no cambian.** Su entrada, sus alcances y su historial son los de antes.

## CLI `desarrollo`

Para que una IA (o una persona) mire y escriba en el tablero desde la línea de órdenes, con lo mismo que hace la pantalla salvo la ficha de prueba: aprobar y rechazar son solo de personas, el CLI no lo ofrece y la API lo rechaza con 403 para cualquier máquina. Usa solo la API y la entrada de máquinas.

```sh
pnpm --filter servicios-comunes cli:build    # genera dist/cli/desarrollo.cjs
node desarrollo.cjs guia --corta             # la guía de una página, para pegarla en un chat
```

- **Un solo fichero** (`dist/cli/desarrollo.cjs`, CommonJS) que solo necesita Node 20 o posterior. Se hace con `scripts/cli-build.mjs` y el `esbuild` declarado como dependencia de desarrollo (sin dependencias nuevas), con el CSS de `@dys/ui` incrustado. No lleva ninguna librería del servidor; lo que más pesa es `zod` (valida el informe y los ficheros de configuración), y de él se excluyen los mensajes en 40 idiomas que no se usan (947 KB → 585 KB). La imagen de Docker y la integración continua lo generan con `pnpm --filter servicios-comunes cli:build`, en `dist/cli/desarrollo.cjs`. No lee ningún otro fichero propio ni carga módulos que no sean de Node, así que empaquetarlo como ejecutable de Windows (Node SEA, `pkg`…) no exige reescribir nada: `src/cli/main.ts` es lo único que toca `process`.
- **Salida**: si el servidor repite el token o el secreto en una respuesta, se enseña `[oculto]`. Los caracteres de control, de dirección y de ancho cero no se imprimen; con `--json` van escapados.
- **Configuración**, solo por entorno: `DESARROLLO_URL`, `DESARROLLO_CLIENT_ID` y el secreto en `DESARROLLO_CLIENT_SECRET` o, mejor, en un fichero indicado por `DESARROLLO_CLIENT_SECRET_FILE`. La dirección tiene que ser `https://`; con `http://` el secreto viajaría sin cifrar, así que solo se admite en el mismo equipo (`localhost`, `127.0.0.1` o `[::1]`). El secreto como argumento se rechaza sin repetirlo. El token vive solo en memoria, se renueva una vez con un 401 y nunca se imprime ni se guarda. Un 429 dice cuántos segundos esperar. Cada orden pide su token (el servidor limita 20 por minuto y por IP): conviene agrupar el trabajo.
- **Salida**: sin `--json`, texto que termina en «Siguiente paso» con órdenes para copiar; con `--json`, solo JSON en la salida estándar y todo lo demás en el error estándar. Códigos: `0` bien, `1` error del servicio o de la conexión, `2` uso incorrecto (no se ejecutó nada). Las escrituras admiten `--simular`.
- **Buscar por número**: `buscar 20 --aplicacion alfa` (o `#20`) usa el repositorio de esa aplicación; sin `--aplicacion`, el único que usen todas. Con varios repositorios distintos pide la aplicación. `GET /api/me` y `GET /api/yo-maquina` llevan el `repositorio` de cada aplicación; la pantalla busca igual (`123` o `#123`, con la aplicación elegida o un repositorio único).
- **Ayuda dentro del CLI**: `guia`, `guia --corta`, `guia <tema>`, `ayuda <orden>`, `comprobar` y `contexto` (guía corta y estado, con límite de tamaño, para pegar en un chat si la IA no ejecuta órdenes).

| Orden                                                         | Qué hace                                                                                   | Alcance                      |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | ---------------------------- |
| `aplicaciones`, `resumen`, `listar`, `ver`, `traza`, `buscar` | Mirar (`ver --descargar` baja los pantallazos)                                             | `leer`                       |
| `comentar`, `adjuntar`, `vincular`, `desvincular`, `mover`    | Escribir en tareas existentes                                                              | `actualizar`                 |
| `crear`, `planificar`, `fechas`, `descartar`                  | Crear y decidir                                                                            | `administrar`                |
| `personas`                                                    | Nombres en uso (`leer`); cambiar resolutores (`actualizar`) y solicitantes (`administrar`) | según el cambio              |
| `informe`, `panel`, `exportar`                                | Informe, panel HTML para reuniones, datos en JSON                                          | `leer`                       |
| `guia`, `ayuda`, `contexto`, `comprobar`                      | Ayuda y diagnóstico                                                                        | ninguno (`contexto`: `leer`) |

Cada orden se define **una sola vez** en `src/cli/ordenes.ts` (argumentos, alcance, ejemplos, errores, rutas de la API que cubre): de ahí salen el análisis de argumentos, la ayuda y la guía. Las pruebas ejecutan contra la aplicación real (puerto 0) todos los ejemplos de la guía y comparan lo que escriben con `src/cli/salidas.json`; si cambia una salida, se regenera con `GRABAR_SALIDAS=1 pnpm --filter servicios-comunes exec vitest run tests/cli-guia.test.ts` y se revisa el cambio. Otra prueba exige que cada ruta de escritura de la API tenga su orden o conste en `RUTAS_EXCLUIDAS` con el motivo.

El panel (`panel --salida reunion.html`) es un HTML sin servidor ni recursos externos, con política CSP restrictiva (el programa solo se ejecuta por su huella), los datos del informe incrustados como JSON escapado y textos de tareas siempre como texto. Contiene datos internos: no se sube a un repositorio.

## `dys`

Un solo programa para **todas** las aplicaciones de la Lanzadera, pensado para que lo use cualquier IA o persona: descubre solo qué puede hacer y cada respuesta termina con la orden siguiente, escrita entera. No lleva las órdenes escritas: las lee de `GET <base>api/ordenes` de cada aplicación (el formato está en `src/shared/ordenes.ts`) y solo enseña lo que el servidor da a esa persona. Consulta y ejecuta escrituras (`POST`, `PATCH`, `PUT`, `DELETE`) con cuerpo JSON; las operaciones delicadas quedan pendientes de confirmación en la campana de la Lanzadera.

```sh
pnpm --filter servicios-comunes cli:build   # genera dist/cli/dys.cjs y su version.json (y dist/cli/desarrollo.cjs, sin cambios)
dys entrar https://lanzadera.example        # en una ventana de la persona: pide el token sin enseñarlo
dys                                          # quién es, qué aplicaciones tiene y por dónde seguir
dys tablero                                  # las órdenes de una aplicación (consulta y cambio)
dys tablero listar-tareas --aplicacion alfa  # una consulta; --ayuda explica sus datos
dys tablero comentar-tarea --id 12 --texto "Revisado." # una escritura con cuerpo JSON
dys confirmacion tablero 42                  # estado de una confirmación pendiente en la Lanzadera
dys sincronizar --tarea 12 --pr 45           # registra la PR (con commit/fecha) y pasa a prueba si ya está desplegada
dys salir                                    # quita el token de este equipo
node dys.cjs instalar                        # (Windows) con el dys.cjs descargado de la Lanzadera: lo instala
dys actualizar                               # lo cambia por la versión nueva de la Lanzadera, si la hay
dys desinstalar                              # lo quita del equipo y del Path
```

- **Uso**: `dys` · `dys entrar <dirección>` · `dys salir` · `dys instalar` · `dys actualizar` · `dys desinstalar` · `dys confirmacion <aplicacion> <id>` · `dys sincronizar --tarea <id> --pr <numero> [--repositorio <owner/repo>] [--commit <sha>] [--fecha <iso>]` · `dys ayuda` · `dys <aplicacion>` · `dys <aplicacion> <orden> [--dato valor …]` · `dys <aplicacion> <orden> --ayuda`. Opciones en cualquier sitio: `--json`, `--todo` (todas las filas; sin ella, 20), `--guardar <fichero>`, `--ayuda`, `--version` (`dys 0.1.0`). Códigos de salida: `0` bien, `1` error del servicio o del equipo, `2` uso incorrecto (no se ejecutó nada). Los textos están en castellano; el código, en inglés.
- **Entrar**: `dys entrar` solo pide el token si la entrada y la salida son una terminal de verdad; en cualquier otro caso (una IA que ejecuta órdenes, una tubería) no espera: dice que lo haga la persona en una ventana suya. Comprueba el token contra `GET /api/token/yo` **antes** de guardarlo y no guarda nada si falla. Un token escrito en la orden se rechaza sin repetirlo.
- **Dónde vive el token**: solo en el almacén de credenciales de Windows (una credencial genérica de nombre `dys`; la dirección de la Lanzadera es su nombre de usuario y el token, su secreto), por `powershell.exe` y un guion fijo. El token va solo por la entrada estándar de PowerShell al guardar y vuelve solo por su salida al leer: nunca en los argumentos, el entorno, un fichero, un registro ni un error. No hay ficheros de configuración ni estado. Si el almacén no está (otro sistema operativo) o falla, lo dice y no guarda el token en ningún otro sitio. Cada orden que usa la red llama primero a `GET /api/token/yo`: no hay caché.
- **Adónde viaja el token**: solo a la dirección de la Lanzadera fijada al entrar, por `https` (`http` solo en el mismo equipo, como en el CLI `desarrollo`), sin cookies. La dirección de una petición sale de esa dirección, la `base` de la aplicación y la `ruta` de la orden, y se comprueba al final: una `base` o una `ruta` declarada que se salga de su sitio (`//otro`, `..`, `\`, `@`, una dirección completa) se descarta y se avisa. No se siguen redirecciones. Si el servidor repite el token en una respuesta, sale `[oculto]`; en un fichero de `--guardar` no, porque se escriben los bytes exactos.
- **Errores del token**: caducado, retirado, desconocido, que no llega o mal formado, con una sesión de más, sin el ámbito, aplicación que no admite tokens, persona que ya no figura, operación que pide confirmación y demasiados intentos se dicen con palabras distintas, con qué hacer y la orden que lo arregla. Un 401 no se repite. Avisa desde 30 días antes de caducar y, si esta versión es anterior a la mínima que pide la Lanzadera, avisa y sigue dejando consultar. `dys` no se actualiza solo: el aviso termina proponiendo `dys actualizar`, y la persona decide.
- **Lo que viene de fuera** (títulos, comentarios, nombres, la respuesta de un servidor) sale como dato entre «…», en una línea y sin secuencias de terminal ni caracteres de control, y nunca dentro de la orden propuesta. Las órdenes propuestas solo llevan valores del ejemplo que declara la aplicación, números que la persona escribió o, tras una lista, el número de su primer elemento; si un ejemplo no se puede escribir igual en PowerShell, cmd y bash, no se propone.
- **Salida**: sin `--json`, objetos como «campo: valor» y listas de una línea por elemento (con los primeros campos de texto o número), cortas y con lo anidado resumido; con `--json`, `{ ok, datos, siguiente, avisos }` (o `{ ok: false, error: { codigo, mensaje }, siguiente }`) con el dato exacto del servidor. Una orden que devuelve un fichero (imágenes, hojas de cálculo) exige `--guardar <fichero>` y no sobrescribe uno que ya exista.
- **Escrituras y confirmaciones**: las órdenes con `nivel: "cambiar"` (`POST`, `PATCH`, `PUT`, `DELETE`) validan sus parámetros de ruta, consulta y cuerpo JSON (incluidos enteros, booleanos, listas, objetos JSON y `null` cuando la ayuda del campo lo indica) antes de llamar, sin esperar nada por entrada estándar; si falta un dato o es inválido, devuelven código `2` con la orden corregida. No se envían `Cookie`, `Origin` ni `Sec-Fetch-Site`. Cuando una operación delicada responde `202` con `codigo: "confirmacion_pendiente"`, `dys` sale con `0`, explica que aún no se ha ejecutado y requiere confirmación en la campana de la Lanzadera, muestra `id`, el texto del servidor y `caducaEn`, y propone `dys confirmacion <aplicacion> <id>` como siguiente paso. `dys confirmacion <aplicacion> <id>` consulta `GET <base>api/confirmaciones/<id>` e informa con claridad de los cinco estados (`pendiente`, `confirmada`, `rechazada`, `caducada`, `obsoleta`).
- **Sincronización de PR (`dys sincronizar`)**: registra una PR en la ronda abierta de una tarea (`POST /api/tareas/:id/vinculos`) o completa su `commit` y `fechaUnion` si ya estaba vinculada (`PATCH /api/tareas/:id/vinculos/:vid`, migración `0012_vinculos_commit`), sin duplicar vínculos al repetirla. Cuando falta `--commit` o `--fecha`, consulta la PR mediante `gh pr view` con argumentos fijos (sin intérprete de órdenes) y trata el título de la PR estrictamente como dato no fiable. Solo mueve la tarea de «En desarrollo» a «Para prueba» cuando `GET /api/aplicaciones/:clave/version` devuelve un commit hexadecimal válido y `git merge-base --is-ancestor` confirma que el commit de la PR ya está contenido en la versión desplegada.
- **Límites**: quien copie el token puede hacer lo que el token dice, así que se trata como una contraseña. Las órdenes que suben ficheros (`donde: "archivo"`, como `subir-pantallazo`) salen como «todavía no desde dys» y se niegan antes de llamar. Los permisos los decide siempre el servidor: ocultar una orden no la prohíbe ni la permite.
- **Descargar e instalar** (Windows, sin administrador): la Lanzadera publica `version.json` (`{ "version", "fichero": "dys.cjs", "sha256" }`, que escribe `cli:build` a partir del fichero que acaba de generar, con la versión que dice el propio programa) y `dys.cjs` en `/desarrollo/descargas/dys/`. La persona descarga `dys.cjs` y ejecuta `node dys.cjs instalar`: copia el fichero a `%LOCALAPPDATA%\Programs\dys\` con un `dys.cmd` (CRLF; dice en una línea si Node no está en el Path) y un `dys` (LF, para Git Bash), y añade esa carpeta al final del `Path` del usuario (`HKCU\Environment`, valor `Path`) avisando a las ventanas abiertas; las nuevas lo ven, las abiertas no. Repetirlo no duplica nada (una entrada ya presente con otras mayúsculas, comillas o una barra final cuenta como presente). El `Path` se lee **sin expandir** y se escribe del **mismo tipo** (String o ExpandString) con todo lo que tenía, en su orden, con sus duplicados y sus `%VARIABLES%`; si no se puede leer (o no es texto), no se escribe nada, ni siquiera los ficheros. `instalar` enseña la huella sha256 del fichero instalado para compararla con la de `version.json`. Fuera de Windows lo dice y no hace nada.
- **Actualizar**: `dys actualizar` pide `version.json` y `dys.cjs` a la dirección en la que se entró (sin haber entrado, lo dice) **sin token ni cookies y sin seguir redirecciones** (`pedirPublico`, en `red.ts`, no recibe el token), con un tope de 10 MB, comprueba que `version.json` tiene la forma esperada (`fichero` solo puede ser `dys.cjs`) y la huella, escribe el fichero nuevo al lado y lo renombra encima de una vez; si algo falla (huella, descarga cortada, un 500, una redirección, un fallo al escribir) queda la versión que había. Con la misma versión y la misma huella dice que ya está al día; con la misma versión y otra huella dice que no son el mismo fichero, qué puede haber pasado y cómo poner el publicado, sin cambiar nada; una anterior no la instala. Un `dys` que no está instalado (ejecutado desde otra carpeta) dice cómo instalarlo y no toca ese fichero. **La huella que se sirve al lado solo detecta una descarga dañada, no una suplantada**: quien pudiera cambiar el fichero podría cambiar también la huella; no hay firma.
- **Desinstalar**: `dys desinstalar` quita `dys.cjs`, `dys.cmd` y `dys` de la carpeta de instalación (y la carpeta si queda vacía) y su entrada del `Path`, y nada más: lo que la persona haya dejado en la carpeta se queda y se dice. No quita el token: recuerda que se quita con `dys salir`.
- **Código**: `src/cli/dys/` (el punto de entrada, `main.ts`, es lo único que toca `process`); se empaqueta con las mismas opciones que el otro CLI en `dist/cli/dys.cjs`, un solo fichero que solo necesita Node 20 o posterior. Las pruebas (`tests/dys-*.test.ts`) lo ejecutan con una Lanzadera de mentira que reenvía al tablero real y a una aplicación inventada cuyas órdenes `dys` no conoce; `tests/dys-credenciales-windows.test.ts` usa el almacén de Windows de verdad y `tests/dys-instalar-windows.test.ts` el registro (en una clave de prueba al azar bajo `HKCU\Software`, nunca `HKCU\Environment`, y una carpeta temporal); ambos solo corren en Windows. `tests/dys-instalar.test.ts` y `tests/dys-actualizar.test.ts` prueban el resto con un Path en memoria y una carpeta temporal, en cualquier sistema, y `tests/descargas.test.ts` el servidor.

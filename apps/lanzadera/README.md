# lanzadera-web

## Arranque rápido

```sh
docker compose up -d --build            # migra al arrancar
docker compose run --rm alta-admin      # da de alta a la primera persona administradora (solo si no hay ninguna activa)
```

Antes hay que definir en el entorno `POSTGRES_PASSWORD`, `SESSION_SECRET` (32 caracteres o más) y los datos de la persona administradora (`LANZADERA_ADMIN_EMAIL`, `LANZADERA_ADMIN_NOMBRE` y `LANZADERA_ADMIN_PASSWORD`); sin las dos primeras, `docker compose` no arranca. En Windows, `scripts/preparar-entorno.ps1` los pide y los deja en un fichero local que git ignora.

Las aplicaciones de `config/aplicaciones.json` tienen que estar en `tbaplicaciones`, la tabla de Access: la web nunca crea ni completa sus filas; solo modifica los datos de la ficha (véase `PUT /api/admin/aplicaciones/:id`).

- **Base desechable** (este arranque rápido, con `MIGRAR_REPLICA=1`): las filas, ficticias, las pone la migración si la tabla está vacía. Con alguna fila no toca nada.
- **Primera instalación sobre la base común:** vienen del traslado del Access, que va antes de `alta-admin`. Si falta alguna, `alta-admin` termina con código 1, dice cuáles (identificador y nombre) y no cambia nada: complete el traslado y repita la orden.
- **En uso normal** la aplicación arranca igual: la que no tiene fila no se ofrece en el menú y al arrancar queda el aviso `aplicaciones.sin_fila` (WARN), con los identificadores, en el registro. Tampoco da pase a nadie, ni a la administradora general ni con un token, ni sale en los permisos de una persona; pedir un cambio de permisos en ella responde 409 y no guarda nada. La aplicación vuelve en cuanto tenga su fila; no hay que repetir `alta-admin`. Si la fila se borró, los permisos de las personas en esa aplicación se borraron con ella y no vuelven al reponerla: hay que recuperarlos del traslado o darlos otra vez.

La persona administradora se crea sin matrícula ni usuario de red. Complételos después en su ficha («Personas» › «Ficha» › «Modificar»): son obligatorios para guardar cualquier otro cambio en sus datos.

Para tener además personas sintéticas: `docker compose exec -e ALLOW_DEV_SEED=1 -e SEED_CORREO_BASE -e SEED_PASSWORD -e SEED_ADMIN_PASSWORD app node dist/server/seed.js`, con esas tres variables definidas en el entorno. La siembra solo se ejecuta sobre una base sin usuarios ni datos copiados de Access: si ya hay alguno, se niega y no cambia nada.

Para comprobar identidades cuando las respuestas del catálogo pasan de una aplicación a otra: `docker compose exec app node dist/server/identificadores-cli.js <fichero.json>`. Solo lee; escribe un fichero con el identificador del pase (`sub`) y el correo de cada persona con cuenta, y no sobrescribe uno existente. Si algún correo con cuenta está repetido en el legacy, se niega y no escribe nada. La salida son solo recuentos.

Para desarrollar: Node 24 y pnpm (`corepack enable`), luego, en la raíz del monorepo, `pnpm install` y `pnpm --filter lanzadera-web dev`
(variables `DATABASE_URL` y `SESSION_SECRET`; migraciones con `MIGRAR_REPLICA=1 pnpm --filter lanzadera-web db:migrate`, solo en una base desechable; datos con `pnpm --filter lanzadera-web db:seed` y las variables de la siembra).

## Migraciones

El servidor comprueba siempre, antes de escuchar, que la base tenga todas las migraciones de su versión. Solo lee `lanzadera.kysely_migration`: no aplica ni crea nada.

| Variable             | Para qué                                                                                                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MIGRAR_AL_ARRANCAR` | Sin definir o con `1`, la imagen migra y después arranca el servidor. Con `0`, arranca el servidor sin migrar. Con cualquier otro valor, o si está vacía, no arranca y lo dice en la salida. |

| Estado de la base                                     | Qué hace el servidor                                                                     |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Al día                                                | Arranca.                                                                                 |
| Le falta alguna migración                             | No arranca (código 1): `migraciones.pendientes` (FATAL) en el registro, con sus nombres. |
| Tiene migraciones que esta versión no conoce          | Arranca: `migraciones.desconocidas` (WARN), con sus nombres.                             |
| No se puede leer la tabla (no existe, permiso, caída) | No arranca (código 1): `migraciones.sin_comprobar` (FATAL), sin datos de la conexión.    |

Para migrar aparte basta `DATABASE_URL`, que puede ser la de otro rol; las demás variables del servidor no hacen falta. Termina con código 0, o con 1 si falla:

```sh
docker run --rm -e DATABASE_URL --entrypoint node <imagen> dist/server/migrate.js
```

Cada migración se confirma por separado y en orden. Si una falla, las anteriores quedan aplicadas, de ella no queda nada y al repetir la orden se sigue por ella. Mientras tanto, la versión anterior sigue atendiendo, pero, si se reinicia, únicamente vuelve a arrancar sin migrar (véase «Volver a una versión anterior»).

### Dos roles de PostgreSQL

En una instalación, el rol que migra es dueño del esquema `lanzadera` y solo se usa al instalar y al actualizar; el que atiende no es dueño de nada, y por eso no puede cambiar ni borrar la auditoría. Los dos los crea, con su contraseña, quien administra la base: la aplicación no crea roles. Si `PUBLIC` no puede conectarse a la base, el que atiende necesita además `GRANT CONNECT ON DATABASE <base> TO <rol>`, que no está en ningún fichero de permisos: sin él, el servidor no arranca (`migraciones.sin_comprobar`, código 42501).

| Orden                                               | Rol del `DATABASE_URL` | Permisos que necesita                                         |
| --------------------------------------------------- | ---------------------- | ------------------------------------------------------------- |
| `migrate.js`                                        | El que migra           | Ser dueño del esquema `lanzadera`, o poder crearlo en la base |
| El servidor (`MIGRAR_AL_ARRANCAR=0`)                | El que atiende         | `config/permisos-rol-propio.sql` y `config/permisos-rol.sql`  |
| `alta-admin`, `enlace-admin`, `identificadores-cli` | El que atiende         | Los mismos                                                    |
| `seed.js` y `MIGRAR_REPLICA=1`                      | El dueño de la base    | Solo en bases desechables                                     |

| Fichero                          | Sobre qué                              | Quién lo aplica                  |
| -------------------------------- | -------------------------------------- | -------------------------------- |
| `config/permisos-rol-propio.sql` | `lanzadera`                            | `migrate.js`, con `ROL_SERVICIO` |
| `config/permisos-rol.sql`        | `lanzadera_legacy` y la cola de correo | Quien administra la base, a mano |

`ROL_SERVICIO`, opcional, es el nombre del rol que atiende (por ejemplo `lanzadera_web`): letras minúsculas, cifras y guion bajo, empezando por letra, hasta 63 caracteres. Con ella, `migrate.js`, después de migrar, retira a ese rol todo lo que tenga sobre el esquema `lanzadera` y le concede lo del fichero, en una sola transacción: el resultado es siempre el mismo, también al repetirla o después de restaurar la base. Sin ella, solo migra. Si el nombre no vale (tampoco vacío), el rol no existe, es el que migra, pertenece a algún otro rol (heredaría sus permisos), `PUBLIC` tiene permisos en el esquema (salvo ejecutar sus funciones, que son de disparadores y no se pueden llamar), otro rol le concedió alguno, el esquema o alguna tabla son de otro dueño, o algo falla, termina con código 1, deja `db.permisos_rol` (FATAL) en el registro, que nombra lo que sobra, y los permisos se quedan como estaban; lo de `PUBLIC` nunca lo quita la aplicación, sino quien administra la base; las migraciones ya aplicadas no se deshacen.

Fuera del esquema `lanzadera` la aplicación no concede ni retira nada. Si ese rol tiene allí algún permiso sobre esquemas, tablas, secuencias o columnas que no está en `config/permisos-rol.sql`, o es dueño de algo, `migrate.js` lo nombra en un aviso, `db.permisos_rol_de_mas` (WARN), y termina bien: lo retira quien administra la base.

```sh
docker run --rm -e DATABASE_URL -e ROL_SERVICIO=lanzadera_web --entrypoint node <imagen> dist/server/migrate.js
```

### Actualizar

Con la versión anterior atendiendo, y después de copiar la base:

1. `migrate.js` de la imagen nueva, con el rol que migra y `ROL_SERVICIO`. Si termina con 1, no siga: corrija la causa y repita.
2. Quien administra la base aplica `config/permisos-rol.sql` de esa imagen, cambiando `<rol>` por el nombre del rol.
3. Se cambia el contenedor: imagen nueva, `DATABASE_URL` del rol que atiende y `MIGRAR_AL_ARRANCAR=0`.

```sh
docker run --rm --entrypoint cat <imagen> config/permisos-rol.sql | sed 's/<rol>/lanzadera_web/g' | psql -v ON_ERROR_STOP=1 -1 -d <base>
```

El paso 2 no se puede dejar para después: sin él, el servidor arranca y `/api/healthz` responde bien, pero nadie puede entrar (500).

### Volver a una versión anterior

Si la actualización trajo migraciones, la imagen anterior no puede migrar: la orden falla al encontrar migraciones que no conoce y el servidor no llega a arrancar. Sin restaurar nada, arranca así:

| Versión a la que se vuelve              | Cómo se arranca                                                                                        | Rol              |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------------- |
| Tiene la migración 0013                 | `MIGRAR_AL_ARRANCAR=0`                                                                                 | El que atiende   |
| Anterior, y conoce `MIGRAR_AL_ARRANCAR` | `MIGRAR_AL_ARRANCAR=0`                                                                                 | El que migra (*) |
| No conoce `MIGRAR_AL_ARRANCAR`          | Sin la orden de entrada de la imagen: `--entrypoint node <imagen> dist/server/index.js` (o en compose) | El que migra (*) |

(*) Esas versiones modifican filas de `auditoria`, y el rol que atiende no puede: con él, «Actuar como» y salir de una suplantación responden 500. Además, al salir no cuentan las escrituras que anotó una versión posterior; los datos siguen en la base y la versión posterior las cuenta.

### Restaurar una copia

Se pierde todo lo escrito después de la copia, también en `lanzadera_legacy`. Se restaura en una base nueva, cuyo dueño es el rol que migra, con `pg_restore --role=<rol que migra> --no-owner --no-privileges`. Después hay que repetir `GRANT CONNECT`, `migrate.js` con `ROL_SERVICIO` y `config/permisos-rol.sql`. Sin `--no-privileges`, una copia hecha con los dos roles trae los permisos de los esquemas, pero no el `CONNECT`, y falla entera si el rol que atiende no existe.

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

## Ayuda

La ayuda de la pantalla (el botón «?» de la cabecera) y el Centro de Ayuda (`/ayuda`, con la entrada «Ayuda» del menú) usan `AyudaDrawer` y `CentroAyuda` de `@dys/ui`. Los artículos están en `src/web/ayuda/catalogo.ts`, con su prueba al lado. El perfil con el que se filtran es el de la persona vista, también durante «Ver como» y «Actuar como». No hay tablero propio de mejoras y propuestas, así que el bloque de soporte no enlaza con ninguno. Quien cambie una pantalla revisa sus artículos y renueva su marca con `pnpm check:ayuda -- --renovar lanzadera <id-del-artículo>`; `pnpm check:ayuda`, desde la raíz, comprueba que ninguna ruta ni pantalla se quede sin artículo.

## Correos

La web añade el mensaje a la cola común (`@dys/correos`) y no lo envía ella. Hoy hay dos: el aviso a quienes administran cuando una cuenta se bloquea por fallos de contraseña y, si se enciende, el enlace de acceso de un solo uso (24 horas) para elegir una contraseña nueva.

| Variable               | Para qué                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CORREO_DESTINATARIOS` | Solo con `reales` los correos van a sus destinatarios. Si falta o dice otra cosa, el aviso no se envía y queda dicho en el registro.                                                                                                                                                                                                                                                                                                            |
| `CORREO_COPIA_OCULTA`  | Copia oculta de cada correo, salvo el del enlace de contraseña. Opcional.                                                                                                                                                                                                                                                                                                                                                                       |
| `ENLACE_POR_CORREO`    | Solo con `si`, tal cual, se envía por correo el enlace de acceso de un solo uso: «He olvidado mi contraseña» en el inicio de sesión y «Enviar enlace por correo» en la ficha de la persona. Con cualquier otro valor o sin definir no se ofrece y sus dos servicios responden 404. Con `si` y sin `DIRECCION_PUBLICA`, la aplicación no arranca.                                                                                                |
| `DIRECCION_PUBLICA`    | Origen con el que se componen los enlaces del correo, por ejemplo `https://lanzadera.ejemplo.invalid`: https y sin ruta (http solo para `localhost`). Nunca sale de la petición. Obligatoria con `ENLACE_POR_CORREO=si`.                                                                                                                                                                                                                        |
| `CORREO_ERRORES`       | Dirección de correo, o varias separadas por `;`, a la que se avisa de un error inesperado del servidor (un 500). Un solo aviso por hora y proceso, que dice cuántos errores se silenciaron desde el anterior; no lleva el mensaje del error ni datos de la petición. Sin definir o vacía, no se avisa. Si alguna parte no es una dirección, la aplicación no arranca. Como los demás correos, solo se encola con `CORREO_DESTINATARIOS=reales`. |

El enlace por correo está apagado salvo que se encienda con `ENLACE_POR_CORREO=si`: el mensaje lleva el enlace en claro, así que no se enciende con datos reales hasta que quien envía la cola borre el cuerpo después de enviarlo. Nunca se envía a una persona administradora general (esas usan la orden `enlace-admin`), como mucho se envían tres por hora a cada cuenta y, con `CORREO_DESTINATARIOS` distinto de `reales`, «He olvidado mi contraseña» solo escribe a la propia persona y la administradora no puede enviarlo.

El rol de la aplicación necesita los permisos sobre la cola que da `config/permisos-rol.sql`. Sin ellos, la cuenta se bloquea igual y el fallo queda en el registro.

## Registro de personas

`DOMINIO_CORREO`: dominio corporativo, sin arroba (por ejemplo, `ejemplo.test`). Con ella, para registrar a una persona que no está en la tabla de Access, su correo debe ser de ese dominio exacto y llevar al menos un punto delante de la arroba. Sin definir no se comprueba y al arrancar queda un aviso (WARN) en el registro. Un valor mal escrito impide arrancar. **En una instalación con datos reales es obligatorio definir `DOMINIO_CORREO`.** No se aplica a `alta-admin`, a la siembra ni a quien ya está en la tabla de Access.

## Personas sin cuenta en la web

`GET /api/admin/personas-sin-cuenta` da a la administración global las personas que figuran en Access y no tienen cuenta en la web, en cualquier estado, y `GET /api/admin/personas-sin-cuenta/:id/ficha`, la ficha de una. `:id` es el de su fila de Access, no el de una cuenta. Solo leen, nunca devuelven contraseñas y no se dan con un token personal (403).

`GET /api/admin/personas-sin-cuenta/:id/permisos` y `GET /api/admin/personas/:id/permisos-guardados` dan, solo para verlos, los permisos guardados de una persona en cualquier estado: la primera, de quien no tiene cuenta en la web (`:id` de su fila de Access); la segunda, de quien la tiene (`:id` de su cuenta), también si está desactivada, de baja o es administradora global. Con un token personal se rechazan. Para cambiar permisos sigue valiendo solo la pantalla de permisos, con sus reglas.

## Tokens personales

Una persona crea, ve y retira sus tokens en «Mi cuenta · Tokens»; quien administra ve además los de todas. Un token se crea con un nombre, una caducidad (30, 90 o 365 días) y los permisos que se elijan, y pide la contraseña. Su valor se enseña una sola vez: la base guarda solo su SHA-256 y los cuatro primeros caracteres. Se retiran solos al cambiar la contraseña (también con un enlace de acceso) y al desactivar a la persona desde la web. Con «Ver como» o «Actuar como» no se gestionan.

Un token se usa con `Authorization: Bearer dys_…`, siempre a la dirección de la Lanzadera, también para las aplicaciones (véase «Usarlos»). **Hoy solo lo admite el tablero** (`/desarrollo/`): con un token, la Lanzadera solo abre `GET /api/token/yo`, y las demás aplicaciones, ninguna.

| Variable                  | Para qué                                                                                                                                                                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOKENS_PERSONAS`         | Identificadores (`tbusuariosaplicaciones.id`) de las personas con tokens, separados por comas. Sin ella o vacía, la función no existe: sin entrada en el menú y con 404 en las rutas. Un valor mal escrito impide arrancar.        |
| `TOKENS_VERSION_MINIMA`   | Opcional. La versión mínima de la CLI, como `1.2.3`, que dice `/api/token/yo`; con una anterior, la CLI no envía cambios y explica cómo actualizarse. Sin ella, `0.0.0`. Un valor mal escrito impide arrancar.                     |
| `TOKENS_AMBITOS_APAGADOS` | Opcional. Partes de los permisos (`aplicacion.parte`, por ejemplo `tablero.catalogo`) que esta instalación no ofrece, separadas por comas: salen con «Todavía no» y el servidor las rechaza. Un valor desconocido impide arrancar. |

El catálogo de permisos está en `src/shared/ambitos.ts`. Un permiso nuevo no entra en los tokens ya creados: cada uno guarda la lista exacta del día en que se creó.

### Usarlos

Se comprueba **en cada petición**, aquí y no en la puerta ni en la aplicación: el token existe (se busca por su SHA-256), no está retirado ni caducado, la persona sigue activa y sin bloqueo en Access y está en `TOKENS_PERSONAS`. Los permisos que valen son los del token, los que la persona tiene **ahora**, los del catálogo y los que `TOKENS_AMBITOS_APAGADOS` no apaga. Si Access desactiva o bloquea a la persona, sus tokens se retiran la primera vez que se intenta usar uno (una sola anotación por token, con el motivo «desactivación», y reactivarla no los devuelve). Salir de `TOKENS_PERSONAS` los desactiva sin retirarlos: al volver, los vivos valen otra vez. Sin `TOKENS_PERSONAS`, todo token da `token_desconocido` (exista o no) y `/api/token/yo` no existe.

Un token abre **solo** `GET /api/token/yo` y la pregunta de la puerta por el pase. Cualquier otra ruta de la Lanzadera, también las que se añadan, lo rechaza con `token_no_admitido` sin mirar si existe; con él nunca hay «Ver como» ni «Actuar como». Tampoco vale con la cookie de sesión a la vez (`token_con_sesion`), ni con la cabecera repetida o escrita de otra forma (`token_mal_formado`): solo es un token `Bearer dys_` y 43 caracteres, una sola vez. Los `Bearer` de las máquinas de hoy, con otro formato, no se miran.

`GET /api/token/yo` (con `Cache-Control: no-store`):

```json
{
  "version": 1,
  "persona": { "nombre": "Persona Ejemplo" },
  "token": {
    "nombre": "PC de casa",
    "caduca": "2031-03-01T10:00:00.000Z",
    "ambitos": ["tablero.tareas:leer"]
  },
  "aplicaciones": [{ "clave": "tablero", "nombre": "Desarrollo", "base": "/desarrollo/" }],
  "versionMinima": "0.0.0"
}
```

`ambitos` son los que valen ahora. `aplicaciones`, solo las que admiten tokens, en las que entra la persona y donde este token tiene algún permiso. Con una sesión de la web y sin token, 401.

| Estado | `codigo`                    | Cuándo                                                                                   |
| ------ | --------------------------- | ---------------------------------------------------------------------------------------- |
| 400    | `token_con_sesion`          | Trae la cookie de sesión y un token                                                      |
| 401    | `token_mal_formado`         | Se parece a un token pero no lo es (otra grafía del esquema, espacios, restos, repetido) |
| 401    | `token_necesario`           | `/api/token/yo` sin token                                                                |
| 401    | `token_desconocido`         | No existe, está mal copiado o la función está apagada                                    |
| 401    | `token_caducado`            | Pasó su fecha                                                                            |
| 401    | `token_retirado`            | Lo retiró alguien o se retiró solo, también por una persona desactivada                  |
| 403    | `token_sin_ambito`          | No tiene ningún permiso en esa aplicación (el detalle lo dice cada aplicación)           |
| 403    | `token_no_admitido`         | Esa aplicación, o esa ruta de la Lanzadera, no admite tokens                             |
| 403    | `token_persona_no_admitida` | La persona ya no está en `TOKENS_PERSONAS`                                               |
| 429    | `demasiados_intentos`       | Con `Retry-After`: 20 valores que no existen desde la misma dirección en 15 minutos      |

Todos son JSON `{ "codigo", "error" }`, con el mensaje en castellano. El 429 cuenta **solo** los valores que no existen, por dirección (hace falta `TRUST_PROXY`, como en el inicio de sesión): quien trae un token que existe nunca se queda fuera por los fallos de otros detrás de la misma dirección. Eso no abre una vía para adivinar: un valor son 256 bits al azar, y la probabilidad de acertar uno por intento no cambia con el límite. El contador está en memoria de cada proceso.

**La puerta.** Con un token, la puerta no pasa la cabecera a ninguna aplicación: pregunta a `GET /api/interno/pase`, con el token y la aplicación, y esta contesta el pase de siempre en `x-lanzadera-pase` más `x-puerta-token: 1`, o siempre 401 con `x-puerta-token-codigo` (y `x-puerta-token-espera`, con 429) para que la puerta componga el error. El pase de un token es `v: 2`, lleva `token` (`id`, `nombre`, `ambitos` de **esa** aplicación) y nunca `suplantacion`; el de la web sigue siendo `v: 1`. Solo se emite para las aplicaciones de `APLICACIONES_CON_TOKEN` (`src/server/aplicaciones-con-token.ts`), que **hoy solo lleva el tablero**: otra aplicación se añade con una línea cuando comprueba los permisos en cada operación y verifica el pase con `admiteTokens` (`@dys/identidad`). Las instaladas hoy rechazan un `v: 2` por sí solas.

**Registro y auditoría.** Del token solo consta su identificador, nunca su valor ni su nombre. De cada petición no se escribe ninguna fila (serían millones y no dirían nada que no diga el registro); queda el último uso de cada token (`ultimo_uso`, como mucho una vez cada 5 minutos, sin alargar nada y sin que su fallo haga fallar la petición, y `ultimo_uso_ip`, avisando en la campana de la persona si cambia de dirección sin exponer el valor del token), el rechazo en el registro estructurado, y la retirada automática de un token de una persona desactivada, en la auditoría de administración.

**Al instalar**, primero la puerta y después la Lanzadera, y no se pone `TOKENS_PERSONAS` hasta tener las dos. Una puerta anterior no conoce los tokens: no los pasa a la Lanzadera ni les da su error, y un `Bearer dys_…` hacia la aplicación de servicios comunes llegaría a su vía de máquinas. Una puerta nueva delante de una Lanzadera anterior los rechaza con `token_desconocido` y nunca deja pasar uno.

## `GET /api/marco`

Solo lectura, para las demás aplicaciones del mismo dominio (las pide el navegador, a la raíz, con su sesión; en `paquetes/ui`, `consultarMarco`). Exige sesión: sin ella, el mismo 401 que `/api/me`. Responde con `Cache-Control: no-store` y solo con lo de la persona efectiva (en una suplantación, la vista):

```json
{
  "persona": { "nombre": "Persona Ejemplo", "cargo": "Tramitadora" },
  "aplicaciones": [
    { "clave": "registros", "nombre": "Registros", "url": "/registros/", "estado": "web" },
    { "clave": "riesgos", "nombre": "Riesgos", "url": null, "estado": "access" }
  ],
  "suplantacion": null
}
```

`aplicaciones` sale de la misma función que `/api/me`; primero las `web` y, dentro de cada grupo, el orden del menú. `suplantacion` es `null` o `{ "modo": "ver" | "actuar", "nombre": "…", "finPrevisto": "…" }`. Nunca lleva correos, identificadores, permisos ni el motivo de la suplantación. Con la cabecera `X-Peticion-De-Fondo` no alarga la sesión; no escribe nada, tampoco auditoría. Un campo nuevo es siempre opcional: las aplicaciones se publican por separado.

## `PUT /api/admin/aplicaciones/:id`

Modifica la ficha de una aplicación. Solo para la administración global con su propia sesión: ni con un token ni durante una suplantación (403). El cuerpo es `{ "anterior": {…}, "nuevo": {…} }`, los dos con los mismos quince datos (`datosAplicacionSchema`, en `src/shared/aplicaciones.ts`); `anterior` es lo que vio quien administra. Responde 200 con `{ "datos": {…} }`. Sin cambios responde igual, pero no escribe ni anota nada.

| Rechazo                                                                                                               | Cuerpo, además de `error`                                        |
| --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 400: falta un dato obligatorio, no cabe o lleva caracteres de control                                                 | `campos`, con un mensaje por dato                                |
| 409: la fila ha cambiado desde que se mostró                                                                          | `actual`, con los datos de ahora                                 |
| 409: nombre o nombre corto repetido, sin distinguir mayúsculas                                                        | `campos`; no va si otra conexión lo guarda en ese mismo instante |
| 409: nombre de una de las cuatro aplicaciones que el Access busca por él (`NOMBRES_PROTEGIDOS`), o ese nombre en otra | `campos.nombre`, con el motivo                                   |
| 503: otra conexión retiene la fila más de 5 segundos                                                                  | —                                                                |

Las cuatro protegidas se reconocen por el identificador o por el nombre guardado; sus demás datos sí se modifican. `EFECTOS_APLICACION` dice qué datos piden confirmación y con qué texto: la pide la pantalla, el servidor no la comprueba. Cada cambio se anota en `lanzadera.auditoria_aplicaciones`, en la misma transacción, con los valores anteriores y nuevos de las columnas cambiadas.

## `GET /api/admin/aplicaciones/:id/uso`

Quién usa una aplicación, solo para la administración global y nunca durante una suplantación (403). Solo lee. Con versión web (`APLICACIONES_WEB`) responde `{ "estado": "web", "personas": [{ "nombre", "correo", "ultimaEntrada", "suplantacion" }] }`; las demás, `{ "estado": "access" }`, porque ahí la web no lo sabe.

Cuenta quien tiene una sesión que el servidor aceptaría en ese momento y una entrada concedida en `entradas_aplicacion` con ella: una vez por persona y siempre quien ha iniciado la sesión. `suplantacion` es `null` o `{ "modo": "ver" | "actuar", "nombre": "…" }`, mientras dura; al terminar, lo que se abrió durante ella deja de contar. `ultimaEntrada` es la primera entrada de la sesión más reciente, porque la puerta anota una por sesión. Los tokens no dejan entrada y no cuentan.

## Los números reales del inicio

El resumen que sirve `GET /api/resumen` es de ejemplo. Los números reales no pasan por el servidor de la Lanzadera: los pide el navegador de la persona a cada aplicación, de fondo y con su sesión, a `GET <aplicación>/api/resumen` (`{ pendientes, urgentes, detalle }`, contrato en `src/shared/resumen.ts`). Las aplicaciones que se leen así son las de `APLICACIONES_CON_RESUMEN_REAL`, en ese fichero; hoy:

| Clave         | Dirección                  | Qué cuenta | De quién es el número                                      |
| ------------- | -------------------------- | ---------- | ---------------------------------------------------------- |
| `expedientes` | `/expedientes/api/resumen` | tareas     | Del departamento: el mismo para todas las personas.        |
| `nc`          | `/nc/api/resumen`          | pendientes | De cada persona: el suyo, y en «Ver como», el de la vista. |

- Solo se pregunta a las aplicaciones que la persona vista puede abrir y que tienen web; a las demás, ni una petición.
- Cada aplicación se lee por su cuenta y con un plazo de 3 segundos: una que falla o tarda no retrasa ni oculta a la otra. La frase de totales suma solo lo leído y dice cuál no cuenta.
- Como el número puede ser de cada persona, nunca se guarda: la clave de la consulta lleva a la persona vista, no se conserva nada al dejar de mirarla, la petición va sin memoria del navegador y cada vez que se abre el inicio se pregunta de nuevo. Al volver con «Atrás» a una página guardada se comprueba quién tiene ahora la sesión: si es la misma persona se lee de nuevo y, si no, la página se recarga.
- Para añadir una aplicación: una línea en esa lista y otra en el `map $sin_anotar` de la puerta (`apps/puerta/nginx/puerta.conf.template`), para que la lectura no cuente como entrada.

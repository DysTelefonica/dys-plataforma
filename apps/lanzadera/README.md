# lanzadera-web

## Arranque rápido

```sh
docker compose up -d --build            # migra al arrancar
docker compose run --rm alta-admin      # da de alta a la primera persona administradora (solo si no hay ninguna activa)
```

Antes hay que definir en el entorno `POSTGRES_PASSWORD`, `SESSION_SECRET` (32 caracteres o más) y los datos de la persona administradora (`LANZADERA_ADMIN_EMAIL`, `LANZADERA_ADMIN_NOMBRE` y `LANZADERA_ADMIN_PASSWORD`); sin las dos primeras, `docker compose` no arranca. En Windows, `scripts/preparar-entorno.ps1` los pide y los deja en un fichero local que git ignora.

Para tener además personas sintéticas: `docker compose exec -e ALLOW_DEV_SEED=1 -e SEED_CORREO_BASE -e SEED_PASSWORD -e SEED_ADMIN_PASSWORD app node dist/server/seed.js`, con esas tres variables definidas en el entorno. La siembra solo se ejecuta sobre una base sin usuarios ni datos copiados de Access: si ya hay alguno, se niega y no cambia nada.

Para comprobar identidades cuando las respuestas del catálogo pasan de una aplicación a otra: `docker compose exec app node dist/server/identificadores-cli.js <fichero.json>`. Solo lee; escribe un fichero con el identificador del pase (`sub`) y el correo de cada persona con cuenta, y no sobrescribe uno existente. Si algún correo con cuenta está repetido en el legacy, se niega y no escribe nada. La salida son solo recuentos.

Para desarrollar: Node 24 y pnpm (`corepack enable`), luego, en la raíz del monorepo, `pnpm install` y `pnpm --filter lanzadera-web dev`
(variables `DATABASE_URL` y `SESSION_SECRET`; migraciones con `MIGRAR_REPLICA=1 pnpm --filter lanzadera-web db:migrate`, solo en una base desechable; datos con `pnpm --filter lanzadera-web db:seed` y las variables de la siembra).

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

## Tokens personales

Una persona crea, ve y retira sus tokens en «Mi cuenta · Tokens»; quien administra ve además los de todas. Un token se crea con un nombre, una caducidad (30, 90 o 365 días) y los permisos que se elijan, y pide la contraseña. Su valor se enseña una sola vez: la base guarda solo su SHA-256 y los cuatro primeros caracteres. Se retiran solos al cambiar la contraseña (también con un enlace de acceso) y al desactivar a la persona desde la web. Con «Ver como» o «Actuar como» no se gestionan.

Hoy un token creado no abre ninguna aplicación: esta parte solo lo guarda.

| Variable                  | Para qué                                                                                                                                                                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TOKENS_PERSONAS`         | Identificadores (`tbusuariosaplicaciones.id`) de las personas con tokens, separados por comas. Sin ella o vacía, la función no existe: sin entrada en el menú y con 404 en las rutas. Un valor mal escrito impide arrancar.        |
| `TOKENS_AMBITOS_APAGADOS` | Opcional. Partes de los permisos (`aplicacion.parte`, por ejemplo `tablero.catalogo`) que esta instalación no ofrece, separadas por comas: salen con «Todavía no» y el servidor las rechaza. Un valor desconocido impide arrancar. |

El catálogo de permisos está en `src/shared/ambitos.ts`. Un permiso nuevo no entra en los tokens ya creados: cada uno guarda la lista exacta del día en que se creó.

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

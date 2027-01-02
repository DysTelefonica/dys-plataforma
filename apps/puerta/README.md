# Puerta

Proxy nginx delante de la Lanzadera y de las aplicaciones. Es el único punto de entrada: en cada petición a una aplicación pregunta a la Lanzadera quién es la persona y si puede entrar.

## Ajustes

| Variable                   | Qué es                                                                             |
| -------------------------- | ---------------------------------------------------------------------------------- |
| `PUERTA_LANZADERA`         | Dirección interna de la Lanzadera, `equipo:puerto`                                 |
| `PUERTA_EXPEDIENTES`       | Dirección interna de Expedientes, que se sirve en `/expedientes/`                  |
| `PUERTA_NO_CONFORMIDADES`  | Dirección interna de No Conformidades, que se sirve en `/nc/`                      |
| `PUERTA_RIESGOS`           | Dirección interna de Riesgos, que se sirve en `/riesgos/`                          |
| `PUERTA_SEGURIDAD`         | Dirección interna de Seguridad, que se sirve en `/seguridad/`                      |
| `PUERTA_HPS`               | Dirección interna de HPS, que se sirve en `/hps/`                                  |
| `PUERTA_CONDOR`            | Dirección interna de Condor, que se sirve en `/condor/`                            |
| `PUERTA_APGEDYS`           | Dirección interna de APGEDYS, que se sirve en `/apgedys/` (pase de AGEDYS TEC)      |
| `PUERTA_SERVICIOS_COMUNES` | Dirección interna de servicios comunes, que se sirve en `/desarrollo/`             |
| `PUERTA_RESOLVER`          | DNS con el que se buscan las direcciones. Por defecto, el de Docker (`127.0.0.11`) |

`PUERTA_LANZADERA` es obligatoria. Las aplicaciones son opcionales: sin su ajuste, su ruta responde 404 y la puerta lo dice al arrancar.

Escucha en el puerto 8080, sin root. El disco puede ser de solo lectura si `/tmp` admite escritura. Su salud está en `/-/salud`.

## La tipografía corporativa

Las cuatro webs usan Telefónica Sans (pesos 400 y 500). Los ficheros tienen licencia: **no están en la imagen ni deben entrar nunca en el repositorio**, ni en las pruebas, ni en lo que publica la integración continua. Se obtienen en el portal de marca de Telefónica y los pone la instalación.

La instalación monta una carpeta, de solo lectura, en `/etc/nginx/letra/` del contenedor, con exactamente estos dos ficheros en WOFF2:

- `telefonica-sans-400.woff2` (Regular)
- `telefonica-sans-500.woff2` (Medium)

La puerta los sirve en `/-/letra/telefonica-sans-400.woff2` y `/-/letra/telefonica-sans-500.woff2`, y en ninguna otra ruta ni con otro nombre: el resto de `/-/letra/…` sigue siendo 404. Solo `GET` y `HEAD` (otro método, 405), sin sesión y sin preguntar a la Lanzadera ni a ninguna aplicación, con `Cache-Control: public, max-age=2592000` (30 días). Los ficheros se leen en cada petición: se pueden cambiar sin reiniciar.

Sin ellos, o sin la carpeta entera, no pasa nada grave: la puerta arranca y funciona igual, las webs pintan el texto con la letra de siempre (`Segoe UI` y las del sistema) y el navegador recibe un 404 con `Cache-Control: no-store`, de modo que la letra se use en cuanto se instale, sin esperar a que caduque nada. Al arrancar, una línea dice si está instalada o qué fichero falta; en el registro de acceso, esas peticiones llevan `reason: letra_sin_instalar`.

## Por dónde va cada petición

| Petición                                                                            | Qué hace la puerta                                                                                                |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Ruta que no es de una aplicación                                                    | A la Lanzadera, sin tocarla                                                                                       |
| `/<aplicación>/…`                                                                   | Pregunta a la Lanzadera y, si puede entrar, la pasa sin el prefijo, con el pase y sin cookies                     |
| `GET` o `HEAD` de `/<aplicación>/api/healthz`                                       | A la aplicación, sin preguntar y sin pase                                                                         |
| `/<aplicación>/api/…` con `Authorization: Bearer`, y `POST /<aplicación>/api/token` | Solo si la aplicación admite máquinas: sin preguntar, sin pase y sin cookies. El token lo comprueba la aplicación |
| `GET` o `HEAD` de `/desarrollo/descargas/dys/<fichero>`                             | A servicios comunes, sin sesión, sin preguntar y sin pase ni credencial alguna (véase «Tokens personales»)        |
| `Authorization: Bearer dys_…` (un token personal)                                   | A la Lanzadera, que lo comprueba y da el pase; la aplicación recibe el pase, nunca el token (véase abajo)         |
| Ruta ambigua (`//`, `..`, `%2f`, `%2e`, `\`…)                                       | 400                                                                                                               |

Nunca llegan a una aplicación el pase ni las cookies que envíe el navegador, y nunca vuelven de ella `Set-Cookie`, `x-lanzadera-pase` ni órdenes `X-Accel-*`.

## Cuando algo no contesta

Si la Lanzadera o una aplicación están paradas, por una actualización o por una avería, la puerta no puede saber cuál de las dos es, y su texto vale para ambas: «No está disponible en este momento. Puede que se esté actualizando. Vuelva a intentarlo en unos minutos.»

| Qué ha pasado                                                   | Estado    | Navegación sin token                  | Lo demás, y siempre con un token |
| --------------------------------------------------------------- | --------- | ------------------------------------- | -------------------------------- |
| La aplicación, o la Lanzadera en sus rutas, no contesta o corta | 502 o 504 | Una página con enlace para reintentar | JSON `{ "error" }`               |
| Falla la pregunta a la Lanzadera por el pase                    | 503       | La misma página                       | JSON `{ "error" }`               |

Con un token personal, el JSON del 502 y del 504 lleva además `codigo`: `aplicacion_caida` o `lanzadera_caida`, el mismo motivo que queda en el registro. Todas estas respuestas llevan `Cache-Control: no-store`. Un 502, 503 o 504 que envíe la propia aplicación llega intacto.

## Tokens personales

Solo es un token personal `Authorization: Bearer dys_` y 43 caracteres, una sola vez. Los `Bearer` de las máquinas, con otro formato, siguen su vía de siempre. Lo demás que se le parece no sigue por ninguna otra vía:

| Petición                                                                                      | Qué hace la puerta                                                                                      |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Mal escrito (otra grafía del esquema, espacios o tabuladores, corto, con restos, sin esquema) | 401 `token_mal_formado`, en cualquier ruta, sin preguntar a nadie                                       |
| `Authorization` repetida                                                                      | 400, el de nginx                                                                                        |
| Con la cookie `lanzadera_sid`, tenga el valor que tenga (se cambian juntos)                   | 400 `token_con_sesion`: no elige una de las dos credenciales                                            |
| A una ruta de la Lanzadera que no es `GET /api/token/yo`                                      | 403 `token_no_admitido`, sin pasarla                                                                    |
| `/api/token/yo`                                                                               | A la Lanzadera, con el token: es la única ruta suya que lo recibe                                       |
| `/<aplicación>/…`                                                                             | Pregunta a la Lanzadera con el token y la aplicación; la aplicación recibe el pase, sin `Authorization` |

Los errores llegan al cliente como JSON `{ "codigo", "error" }`, con `Cache-Control: no-store` y, con 429, `Retry-After`; nunca una página ni un salto al inicio de sesión, aunque pida HTML. Los estados y los mensajes son los de la Lanzadera (`apps/lanzadera/src/server/uso-tokens.ts`): se cambian juntos. Una Lanzadera anterior, que no conoce los tokens, da 401 sin código: es `token_desconocido`, y aunque diera el pase, sin `x-puerta-token: 1` la puerta no lo deja pasar (503).

**Descarga sin sesión.** `GET` y `HEAD` de `/desarrollo/descargas/dys/<fichero>`, con el nombre solo de letras, cifras, `.`, `-` y `_`, van a servicios comunes sin pregunta, sin pase y sin `Authorization`, cookies ni pase hacia la aplicación. Cualquier otra ruta de `/desarrollo/` (también la carpeta sin su barra, con otras mayúsculas, con `;`, `%` o `..`, y cualquier otro método) pide sesión como siempre.

**Al instalar**, primero esta puerta y después la Lanzadera con `TOKENS_PERSONAS`.

## Lo que espera de la Lanzadera

`GET /api/interno/pase`, con la cookie del navegador, `X-Puerta-Aplicacion` (la clave de la aplicación) y `X-Puerta-Metodo` (el método original), y `X-Puerta-Sin-Anotar`:

- `204` con el pase en `x-lanzadera-pase`: puede entrar;
- `401`: no hay sesión; `403`: no puede entrar.

Con un token personal, además, `Authorization` lleva solo ese token (a ningún otro destino llega). La Lanzadera contesta `204` con el pase y `x-puerta-token: 1`, o `401` con `x-puerta-token-codigo` (un código de la lista de arriba) y, con `demasiados_intentos`, `x-puerta-token-espera` en segundos. Cualquier otra respuesta es un error de token desconocido.

`X-Puerta-Sin-Anotar` la pone la puerta siempre: `1` solo para `GET /desarrollo/api/me`, `GET /desarrollo/api/catalogos` y `GET /desarrollo/api/confirmaciones`, que el menú y la campana de la Lanzadera preguntan en segundo plano; `entrada` solo para `GET /expedientes/api/resumen` y `GET /nc/api/resumen`, que la portada de la Lanzadera lee de cada aplicación con datos reales; y vacía en cualquier otro caso, con la dirección original exacta (sin normalizar, con mayúsculas y sin consulta). Con `1`, la Lanzadera no anota la entrada ni el «sin acceso»; con `entrada`, no anota la entrada, pero el «sin acceso» sí consta; la respuesta es la misma. Para añadir otra aplicación a la portada, una línea más en el `map $sin_anotar` de `nginx/puerta.conf.template`. Lo que mande el navegador nunca llega.

Una navegación sin sesión se envía a `/?volver=<ruta y consulta>`. `volver` va sin codificar y es todo lo que sigue hasta el final de la dirección. La Lanzadera debe comprobar que es una ruta local antes de usarlo.

## Cabeceras de seguridad

Toda respuesta que sale de la puerta (la de una aplicación, la de la Lanzadera, las redirecciones y los errores que contesta la propia puerta) lleva `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` y una `Content-Security-Policy`. Las aplicaciones no tienen que ponerlas. Si quien contesta ya envía una de ellas, vale la suya y no se repite. Las respuestas de `/api/…` y `/<aplicación>/api/…` (salvo la salud) llevan `Cache-Control: no-store` si quien contesta no envía el suyo.

Los valores están en `nginx/seguridad.conf` y las cabeceras las pone `nginx/seguridad-cabeceras.conf`, incluido en `http`. `add_header` solo se hereda si el bloque no declara otro: todo `location` (o `if`) que tenga un `add_header` propio debe incluir también `seguridad-cabeceras.conf`, o su respuesta sale sin ellas.

## Registro

Una línea JSON por petición, sin nada que haya escrito quien llama: no lleva la ruta, porque puede contener un correo o un nombre. La ruta que llega a una aplicación la registra ella, como plantilla y con la misma `correlation_id`.

- `method`: el método, u `OTRO` si no es de los habituales.
- `kind`: `pagina`, `api` o `salud`.
- `reason`: por qué no ha llegado a su destino; vacío si ha llegado, responda lo que responda la aplicación.

| `reason`                | Qué ha pasado                                                             |
| ----------------------- | ------------------------------------------------------------------------- |
| `ruta_ambigua`          | La ruta se podría entender de dos formas                                  |
| `ruta_reservada`        | Es una ruta interna de la puerta o de la Lanzadera                        |
| `letra_sin_instalar`    | Se pide la tipografía y la instalación no ha puesto ese fichero           |
| `aplicacion_sin_ajuste` | La aplicación no está en este despliegue                                  |
| `sin_sesion`            | Nadie ha entrado en la Lanzadera                                          |
| `sin_acceso`            | La persona no puede entrar en esa aplicación                              |
| `aplicacion_caida`      | La aplicación no contesta o corta                                         |
| `lanzadera_caida`       | La Lanzadera no contesta o falla al preguntarle                           |
| `demasiado_grande`      | El cuerpo supera el máximo                                                |
| `peticion_incorrecta`   | nginx no la entiende: cabeceras inválidas o demasiado largas, por ejemplo |

Los errores de un token personal tienen su propio motivo, el mismo código que se devuelve al cliente: `token_mal_formado`, `token_con_sesion`, `token_no_admitido`, `token_desconocido`, `token_caducado`, `token_retirado`, `token_sin_ambito`, `token_persona_no_admitida` y `demasiados_intentos`. Nunca llevan el valor del token.

Los mensajes de error de nginx sobre una petición llevan su primera línea entera, así que están apagados (`nginx/nginx.conf`). Solo quedan los de arranque y vida del proceso.

## Añadir una aplicación

En `nginx/aplicaciones.conf.template`, una línea en `$aplicacion` y otra en `$destino`, con su ajuste `PUERTA_<NOMBRE>`. Las máquinas solo se admiten si se añade a `$admite_maquinas`.

## Probar

`pnpm --filter puerta test` construye la imagen y la prueba con una Lanzadera y unas aplicaciones de mentira. Necesita Docker.

`pnpm --filter puerta test:recorrido` construye además la imagen de la Lanzadera y sigue a una persona de principio a fin: la registran, entra, abre una aplicación mínima (`recorrido/aplicacion.ts`), pierde el permiso, la ven como otra persona, se rota la clave y sale. Levanta PostgreSQL y tarda varios minutos.

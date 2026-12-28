# Puerta

Proxy nginx delante de la Lanzadera y de las aplicaciones. Es el único punto de entrada: en cada petición a una aplicación pregunta a la Lanzadera quién es la persona y si puede entrar.

## Ajustes

| Variable                   | Qué es                                                                             |
| -------------------------- | ---------------------------------------------------------------------------------- |
| `PUERTA_LANZADERA`         | Dirección interna de la Lanzadera, `equipo:puerto`                                 |
| `PUERTA_EXPEDIENTES`       | Dirección interna de Expedientes, que se sirve en `/expedientes/`                  |
| `PUERTA_NO_CONFORMIDADES`  | Dirección interna de No Conformidades, que se sirve en `/nc/`                      |
| `PUERTA_SERVICIOS_COMUNES` | Dirección interna de servicios comunes, que se sirve en `/desarrollo/`             |
| `PUERTA_RESOLVER`          | DNS con el que se buscan las direcciones. Por defecto, el de Docker (`127.0.0.11`) |

`PUERTA_LANZADERA` es obligatoria. Las aplicaciones son opcionales: sin su ajuste, su ruta responde 404 y la puerta lo dice al arrancar.

Escucha en el puerto 8080, sin root. El disco puede ser de solo lectura si `/tmp` admite escritura. Su salud está en `/-/salud`.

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

Nunca llegan a una aplicación el pase ni las cookies que envíe el navegador, y nunca vuelven de ella `Set-Cookie`, `x-lanzadera-pase` ni órdenes `X-Accel-*`. Si la Lanzadera no contesta, 503.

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

`X-Puerta-Sin-Anotar` la pone la puerta siempre: `1` solo para `GET /desarrollo/api/me` y `GET /desarrollo/api/catalogos`, que el menú pregunta solo al pintarse, y vacía en cualquier otro caso, con la dirección original exacta (sin normalizar, con mayúsculas y sin consulta). Con `1`, la Lanzadera no anota la entrada ni el «sin acceso»; la respuesta es la misma. Lo que mande el navegador nunca llega.

Una navegación sin sesión se envía a `/?volver=<ruta y consulta>`. `volver` va sin codificar y es todo lo que sigue hasta el final de la dirección. La Lanzadera debe comprobar que es una ruta local antes de usarlo.

## Registro

Una línea JSON por petición, sin nada que haya escrito quien llama: no lleva la ruta, porque puede contener un correo o un nombre. La ruta que llega a una aplicación la registra ella, como plantilla y con la misma `correlation_id`.

- `method`: el método, u `OTRO` si no es de los habituales.
- `kind`: `pagina`, `api` o `salud`.
- `reason`: por qué no ha llegado a su destino; vacío si ha llegado, responda lo que responda la aplicación.

| `reason`                | Qué ha pasado                                                             |
| ----------------------- | ------------------------------------------------------------------------- |
| `ruta_ambigua`          | La ruta se podría entender de dos formas                                  |
| `ruta_reservada`        | Es una ruta interna de la puerta o de la Lanzadera                        |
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

# seguridad-web

Seguridad. La web cuelga de `/seguridad/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicación `seguridad`): no hay inicio de sesión ni sesiones propias.

## Estado

Carpeta inicial reservada para el desarrollo del primer MVP de solo lectura (servidor, interfaz, entrada por la Lanzadera, CI y UAT automática con Playwright), siguiendo el modelo común de `apps/expedientes` y `apps/no-conformidades`.

# gestion-riesgos-web

Gestión de riesgos. La web cuelga de `/riesgos/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicación `riesgos`): no hay inicio de sesión ni sesiones propias.

## Estado

Carpeta inicial reservada para el desarrollo del primer MVP de solo lectura (servidor, interfaz, entrada por la Lanzadera, CI y UAT automática con Playwright), siguiendo el modelo común de `apps/expedientes` y `apps/no-conformidades`.

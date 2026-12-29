# hps-web

HPS (Habilitación Personal de Seguridad y Solicitudes). La web unifica en una sola aplicación HPS y Solicitudes HPS (D111) y cuelga de `/hps/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicación `hps`, roles Administrador y Calidad en solo lectura): no hay inicio de sesión ni sesiones propias.

## Estado

Carpeta inicial reservada para el desarrollo del primer MVP de solo lectura (servidor, interfaz, entrada por la Lanzadera, CI y UAT automática con Playwright), siguiendo el modelo común de `apps/expedientes`, `apps/no-conformidades` y `apps/seguridad`.

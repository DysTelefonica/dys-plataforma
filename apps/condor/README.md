# condor-web

Condor (gestión de solicitudes PC, CD_CA, CD_CA_SUB y PC_SUB, flujo de estados, revisión de calidad, adjuntos por etapa y peticiones a subcontratistas). La web cuelga de `/condor/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicación `condor`, `IDAplicacion = 23`): no hay inicio de sesión ni sesiones propias.

## Estado

Carpeta inicial reservada para el desarrollo del primer MVP de solo lectura (servidor, interfaz, entrada por la Lanzadera, CI y UAT automática con Playwright), siguiendo el modelo común de `apps/expedientes`, `apps/no-conformidades`, `apps/seguridad` y `apps/hps`.

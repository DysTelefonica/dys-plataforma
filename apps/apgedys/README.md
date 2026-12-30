# apgedys-web

APGEDYS (aplicación unificada de **AGEDYS Técnico** y **AGEDYS ECO**, Decisión 13): DPDs, facturación técnica, proyectos, pedidos, cestas de compra, facturación a clientes/proveedores, pagos NoDYS, GTV, suministradores y visados de calidad/economía/secretaría. La web cuelga de `/apgedys/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicaciones `agedys-tec` y `agedys-eco`, `IDAplicacion = 2` y `3`): no hay inicio de sesión ni sesiones propias.

## Estado

Carpeta inicial reservada para el desarrollo del primer MVP de solo lectura (servidor, interfaz, entrada por la Lanzadera, CI y UAT automática con Playwright), siguiendo el modelo común de `apps/expedientes`, `apps/no-conformidades`, `apps/seguridad`, `apps/hps` y `apps/condor`.

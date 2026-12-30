# apgedys-web

APGEDYS (aplicación unificada de **AGEDYS Técnico** y **AGEDYS ECO**, Decisión 13): DPDs, facturación técnica, proyectos, pedidos, cestas de compra, facturación a clientes/proveedores, pagos NoDYS, GTV, suministradores y visados de calidad/economía/secretaría. La web cuelga de `/apgedys/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase firmado de la Lanzadera (aplicaciones `agedys-eco`, `IDAplicacion = 2`, y `agedys-tec`, `IDAplicacion = 3`, o clave unificada `apgedys`; perfiles Administrador, Calidad, Economía, Secretaría y Técnico): no hay inicio de sesión ni sesiones propias.

## Desarrollo y pruebas

Desde la raíz del monorepo:

```sh
pnpm install
pnpm --filter apgedys-web dev
pnpm --filter apgedys-web check
pnpm --filter apgedys-web typecheck
pnpm --filter apgedys-web test
pnpm --filter apgedys-web build
pnpm --filter apgedys-web uat
```

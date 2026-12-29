# seguridad-web

Seguridad. La web cuelga de `/seguridad/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicación `seguridad`): no hay inicio de sesión ni sesiones propias. En el armazón inicial el modo «Ver como» / «Actuar como» se rechaza hasta incorporar el registro de auditoría en PostgreSQL.

## Comandos

Desde la raíz del monorepo:

- Desarrollo: `pnpm --filter seguridad-web dev`
- Comprobaciones: `pnpm --filter seguridad-web check` y `pnpm --filter seguridad-web typecheck`
- Pruebas unitarias e integración: `pnpm --filter seguridad-web test`
- Compilación: `pnpm --filter seguridad-web build`
- Pruebas UAT con Playwright: `pnpm --filter seguridad-web uat`

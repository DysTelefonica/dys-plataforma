# gestion-riesgos-web

Gestión de riesgos. La web cuelga de `/riesgos/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicación `riesgos`): no hay inicio de sesión ni sesiones propias.

## Comandos

Desde la raíz del monorepo:

```sh
pnpm install
pnpm --filter gestion-riesgos-web dev
pnpm --filter gestion-riesgos-web check
pnpm --filter gestion-riesgos-web typecheck
pnpm --filter gestion-riesgos-web test
pnpm --filter gestion-riesgos-web build
pnpm --filter gestion-riesgos-web uat
```

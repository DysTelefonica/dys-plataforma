# hps-web

HPS (Habilitación Personal de Seguridad y Solicitudes). La web cuelga de `/hps/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicación `hps`, perfiles Administrador y Calidad en solo lectura): no hay inicio de sesión ni sesiones propias.

## Comandos

```sh
pnpm install
pnpm --filter hps-web check
pnpm --filter hps-web typecheck
pnpm --filter hps-web test
pnpm --filter hps-web build
pnpm --filter hps-web uat
```

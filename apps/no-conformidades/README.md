# no-conformidades-web

Gestión de no conformidades. La web cuelga de `/nc/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicación `nc`): no hay inicio de sesión ni sesiones propias. Sin `LANZADERA_JWKS` la aplicación solo arranca con `NODE_ENV` igual a `development` o `test`, con una persona simulada. Quien está viendo o actuando como otra persona no entra (403): antes tiene que salir de ese modo en la Lanzadera.

| Variable         | Valor                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------ |
| `LANZADERA_JWKS` | JSON con las claves públicas de la Lanzadera. Obligatoria fuera de `development` y `test`. |
| `NODE_ENV`       | Sin valor se trata como `production`.                                                      |
| `PORT`           | Por defecto, 8000.                                                                         |
| `APP_COMMIT`     | Versión que devuelve `GET /api/healthz`.                                                   |

## Desarrollar y probar

```sh
pnpm install                                          # en la raíz del monorepo
pnpm --filter no-conformidades-web typecheck          # compila antes los paquetes comunes, que las pruebas necesitan
pnpm --filter no-conformidades-web test               # no necesita Docker
NODE_ENV=development pnpm --filter no-conformidades-web dev   # http://localhost:5173/nc/
```

## UAT

`pnpm --filter no-conformidades-web uat` compila la aplicación y la prueba en Chromium con Playwright, detrás de una puerta de prueba (`uat/puerta.ts`). Los casos están en `uat/datos/casos-*.json`. No necesita Docker y no se ejecuta en la CI. El informe (`informe.html`) y las evidencias quedan en `uat/.resultados/`, que Git ignora y cada ejecución borra.

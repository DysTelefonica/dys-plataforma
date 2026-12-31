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

## Variables de entorno

| Variable          | Valor por defecto | Para qué                                                                                                                  |
| ----------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`        | `production`      | Solo con `development` o `test` se puede arrancar sin `LANZADERA_JWKS`.                                                   |
| `PORT`            | `8000`            | Puerto en el que escucha el servidor.                                                                                     |
| `LANZADERA_JWKS`  | —                 | Claves públicas de la Lanzadera, en JSON. Obligatoria fuera de `development` y `test`.                                    |
| `DATABASE_URL`    | —                 | Conexión a PostgreSQL. Sin ella no hay consultas ni modo «Ver como» / «Actuar como».                                      |
| `ANEXOS_FS_RAIZ`  | —                 | Carpeta de los documentos adjuntos y de ayuda. Sin ella no se pueden subir, descargar ni comprobar.                       |
| `ENTORNO_PRUEBAS` | `0`               | Con `1`, todas las páginas avisan bajo la cabecera de que los datos no son reales. Solo admite `0` o `1`; vacía vale `0`. |
| `APP_COMMIT`      | `dev`             | Commit desplegado, que se muestra en la cabecera.                                                                         |
| `APP_DESPLIEGUE`  | —                 | Fecha y hora del despliegue, que se muestra en la cabecera.                                                               |

# seguridad-web

Seguridad. La web cuelga de `/seguridad/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicación `seguridad`): no hay inicio de sesión ni sesiones propias. En el armazón inicial el modo «Ver como» / «Actuar como» se rechaza hasta incorporar el registro de auditoría en PostgreSQL.

## Subida de adjuntos

- Tamaño: hasta 50 MB por archivo.
- Tres subidas a la vez por proceso, contando las de todas las personas. La cuarta recibe un 503 sin esperar a que llegue el archivo.
- Cinco minutos para que una petición llegue entera al servidor, y 30 segundos como máximo sin recibir datos. Si se agota cualquiera de los dos, no se guarda nada y el servidor contesta 408. La puerta no guarda el archivo, lo pasa según llega (`proxy_request_buffering off`): el plazo cuenta desde que la persona empieza a subirlo.
- Tres segundos de espera por cada bloqueo de la base al guardar. Si se agotan, 503 y no se guarda nada.

## Comandos

Desde la raíz del monorepo:

- Desarrollo: `pnpm --filter seguridad-web dev`
- Comprobaciones: `pnpm --filter seguridad-web check` y `pnpm --filter seguridad-web typecheck`
- Pruebas unitarias e integración: `pnpm --filter seguridad-web test`
- Compilación: `pnpm --filter seguridad-web build`
- Pruebas UAT con Playwright: `pnpm --filter seguridad-web uat`

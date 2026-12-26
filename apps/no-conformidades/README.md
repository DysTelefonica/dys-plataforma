# no-conformidades-web

Gestión de no conformidades. La web cuelga de `/nc/`; la puerta quita el prefijo, así que el servidor solo conoce `/api/...` y `/`.

## Cómo se entra

Solo con el pase de la Lanzadera (aplicación `nc`): no hay inicio de sesión ni sesiones propias. Sin `LANZADERA_JWKS` la aplicación solo arranca con `NODE_ENV` igual a `development` o `test`, con una persona simulada.

Con `DATABASE_URL`, quien usa «Ver como» en la Lanzadera entra en solo lectura con los permisos de la persona vista: un aviso lo dice en pantalla, toda escritura se rechaza (403) y cada petición a la API queda en `noconformidades.auditoria` con los identificadores de las dos personas, nunca sus nombres, y el de correlación, que lleva a su resultado en el registro. A esa tabla la aplicación solo añade filas. Si no se puede anotar, la petición no se atiende (500). Sin `DATABASE_URL` no entra (403), y quien actúa como otra persona no entra nunca (403): antes tiene que salir de ese modo en la Lanzadera.

| Variable         | Valor                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------ |
| `LANZADERA_JWKS` | JSON con las claves públicas de la Lanzadera. Obligatoria fuera de `development` y `test`. |
| `DATABASE_URL`   | Cadena de conexión de PostgreSQL. Opcional: sin ella no se admite «Ver como».              |
| `NODE_ENV`       | Sin valor se trata como `production`.                                                      |
| `PORT`           | Por defecto, 8000.                                                                         |
| `APP_COMMIT`     | Versión que devuelve `GET /api/healthz`.                                                   |

## Desarrollar y probar

```sh
pnpm install                                          # en la raíz del monorepo
pnpm --filter no-conformidades-web typecheck          # compila antes los paquetes comunes, que las pruebas necesitan
pnpm --filter no-conformidades-web test --project sin-base   # no necesita Docker
pnpm --filter no-conformidades-web test               # todas: `tests/bd` y el contrato necesitan Docker
NODE_ENV=development pnpm --filter no-conformidades-web dev   # http://localhost:5173/nc/
```

## Base de datos

El servidor solo la usa para la auditoría de «Ver como»: arranca sin ella. La imagen, si tiene `DATABASE_URL`, aplica al arrancar las migraciones del esquema propio, nunca la réplica. A mano, también con `DATABASE_URL`:

```sh
pnpm --filter no-conformidades-web db:migrate           # solo el esquema propio, `noconformidades`
pnpm --filter no-conformidades-web db:migrate:replica   # además, los esquemas `*_legacy`: solo en bases desechables
pnpm --filter no-conformidades-web db:seed              # datos inventados: solo en una base creada con la réplica
```

La réplica crea `noconformidades_legacy` y las tablas de `expedientes_legacy`, `gestion_riesgos_legacy` y `lanzadera_legacy` que la aplicación solo lee. Se niega en una base con el ajuste `noconformidades.base_comun = 'on'` o si alguno de esos esquemas ya tiene tablas que no creó ella. Las migraciones solo añaden: no borran, no cambian de tipo y no se deshacen.

La semilla se niega, sin escribir nada, en una base marcada como común o si en el registro de la réplica no consta que ella creó las tablas. Las fechas se calculan respecto al día en que se siembra. Repetirla no cambia nada: una fila que ya existe se deja como está. Para tener fechas al día, se crea otra base.

## UAT

`pnpm --filter no-conformidades-web uat` compila la aplicación y la prueba en Chromium con Playwright, detrás de una puerta de prueba (`uat/puerta.ts`). Los casos están en `uat/datos/casos-*.json`. No necesita Docker y no se ejecuta en la CI. El informe (`informe.html`) y las evidencias quedan en `uat/.resultados/`, que Git ignora y cada ejecución borra.

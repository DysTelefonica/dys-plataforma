# dys-plataforma

Aplicaciones web de una misma plataforma, en un solo repositorio: cada una se versiona y se despliega por separado.

| Carpeta | Qué contiene |
| --- | --- |
| [`apps/lanzadera`](apps/lanzadera/README.md) | Entrada única: identificación, menú de aplicaciones y permisos |
| [`apps/expedientes`](apps/expedientes/README.md) | Gestión de expedientes |
| [`apps/no-conformidades`](apps/no-conformidades/README.md) | Gestión de no conformidades |
| [`apps/gestion-riesgos`](apps/gestion-riesgos/README.md) | Gestión de riesgos |
| [`apps/condor`](apps/condor/README.md) | Gestión de solicitudes Condor |
| [`apps/apgedys`](apps/apgedys/README.md) | Gestión técnica y económica APGEDYS |
| `paquetes/` | Código compartido: interfaz, registro, ficheros y base de datos de pruebas |

## Empezar

Hacen falta Node 24, pnpm (`corepack enable`) y Docker para las pruebas con PostgreSQL.

```sh
pnpm install
pnpm --filter lanzadera-web test
pnpm --filter expedientes-web test
```

Cada aplicación explica en su README cómo arrancarla.

Este repositorio lleva solo código, y sus datos de prueba son inventados. La documentación interna está en un repositorio privado.

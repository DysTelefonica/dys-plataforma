# Contexto de construcción: la raíz del monorepo.
#   docker build -f apps/expedientes/Dockerfile --build-arg APP_COMMIT=<sha> .
FROM node:24-slim AS base
RUN corepack enable
WORKDIR /app
# Solo los manifiestos de esta aplicación y de los paquetes compartidos de los
# que dependa (véase paquetes/README.md): pnpm los necesita para resolver el
# lockfile congelado. El código de un paquete solo se copia (en `build`) si la
# aplicación lo usa al compilar; `@dys/pruebas-pg` solo lo usan las pruebas.
# `@dys/almacen-ficheros` lo importa el servidor en ejecución: se compila a su
# `dist/` en `build` y `runtime` lleva ese `dist/` (véase paquetes/README.md).
# `@dys/registro` (el registro estructurado) y `@dys/identidad` siguen el mismo camino.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/expedientes/package.json apps/expedientes/
COPY paquetes/pruebas-pg/package.json paquetes/pruebas-pg/
COPY paquetes/almacen-ficheros/package.json paquetes/almacen-ficheros/
COPY paquetes/excel/package.json paquetes/excel/
COPY paquetes/registro/package.json paquetes/registro/
COPY paquetes/identidad/package.json paquetes/identidad/
COPY paquetes/ui/package.json paquetes/ui/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter expedientes-web...
COPY paquetes/almacen-ficheros paquetes/almacen-ficheros
COPY paquetes/excel paquetes/excel
COPY paquetes/registro paquetes/registro
COPY paquetes/identidad paquetes/identidad
COPY paquetes/ui paquetes/ui
COPY apps/expedientes apps/expedientes
# Solo para servirla sin la puerta (compose.yml local): --build-arg BASE_WEB=/
ARG BASE_WEB=/expedientes/
ENV BASE_WEB=${BASE_WEB}
RUN pnpm --filter expedientes-web build

FROM base AS prod-deps
RUN pnpm install --prod --frozen-lockfile --filter expedientes-web...

FROM base AS runtime
ARG APP_COMMIT=dev
ENV NODE_ENV=production \
    APP_COMMIT=${APP_COMMIT} \
    PORT=8000
WORKDIR /app/apps/expedientes
COPY --from=prod-deps /app/node_modules /app/node_modules
COPY --from=prod-deps /app/apps/expedientes/node_modules ./node_modules
# El enlace del workspace (node_modules/@dys/almacen-ficheros) apunta a /app/paquetes/almacen-ficheros.
COPY --from=build /app/paquetes/almacen-ficheros/package.json /app/paquetes/almacen-ficheros/package.json
COPY --from=build /app/paquetes/almacen-ficheros/dist /app/paquetes/almacen-ficheros/dist
COPY --from=build /app/paquetes/registro/package.json /app/paquetes/registro/package.json
COPY --from=build /app/paquetes/registro/dist /app/paquetes/registro/dist
# `@dys/excel` (exceljs) y `@dys/identidad` (jose, zod) tienen dependencias propias: llevan también su node_modules.
COPY --from=prod-deps /app/paquetes/excel/node_modules /app/paquetes/excel/node_modules
COPY --from=build /app/paquetes/excel/package.json /app/paquetes/excel/package.json
COPY --from=build /app/paquetes/excel/dist /app/paquetes/excel/dist
COPY --from=prod-deps /app/paquetes/identidad/node_modules /app/paquetes/identidad/node_modules
COPY --from=build /app/paquetes/identidad/package.json /app/paquetes/identidad/package.json
COPY --from=build /app/paquetes/identidad/dist /app/paquetes/identidad/dist
COPY --from=build /app/apps/expedientes/dist ./dist
COPY --chmod=755 apps/expedientes/docker-entrypoint.sh ./
USER node
EXPOSE 8000
ENTRYPOINT ["./docker-entrypoint.sh"]

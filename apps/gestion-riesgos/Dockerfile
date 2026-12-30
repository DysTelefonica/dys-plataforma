# Build context: monorepo root.
#   docker build -f apps/gestion-riesgos/Dockerfile --build-arg APP_COMMIT=<sha> .
# node:24.24.0-slim (official Node image). Digest is the multi-platform index.
FROM node:24.24.0-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS node

FROM node AS base
RUN corepack enable
WORKDIR /app
# Only this application's manifest and its shared workspace dependencies,
# required by pnpm to resolve the frozen lockfile.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/gestion-riesgos/package.json apps/gestion-riesgos/
COPY paquetes/almacen-ficheros/package.json paquetes/almacen-ficheros/
COPY paquetes/excel/package.json paquetes/excel/
COPY paquetes/registro/package.json paquetes/registro/
COPY paquetes/identidad/package.json paquetes/identidad/
COPY paquetes/ui/package.json paquetes/ui/
COPY paquetes/pruebas-pg/package.json paquetes/pruebas-pg/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter gestion-riesgos-web...
COPY paquetes/almacen-ficheros paquetes/almacen-ficheros
COPY paquetes/excel paquetes/excel
COPY paquetes/registro paquetes/registro
COPY paquetes/identidad paquetes/identidad
COPY paquetes/ui paquetes/ui
COPY apps/gestion-riesgos apps/gestion-riesgos
RUN pnpm --filter gestion-riesgos-web build

FROM base AS prod-deps
RUN pnpm install --prod --frozen-lockfile --filter gestion-riesgos-web...

# Built from the clean Node image: no corepack or workspace manifests at runtime.
FROM node AS runtime
ARG APP_COMMIT=dev
ARG APP_DESPLIEGUE=
ENV NODE_ENV=production \
    APP_COMMIT=${APP_COMMIT} \
    APP_DESPLIEGUE=${APP_DESPLIEGUE} \
    PORT=8000
WORKDIR /app/apps/gestion-riesgos
COPY --from=prod-deps /app/node_modules /app/node_modules
COPY --from=prod-deps /app/apps/gestion-riesgos/node_modules ./node_modules
# Node reads "type": "module" to load dist/.
COPY apps/gestion-riesgos/package.json ./
# Workspace symlinks (node_modules/@dys/*) point to /app/paquetes/<pkg>.
COPY --from=build /app/paquetes/almacen-ficheros/package.json /app/paquetes/almacen-ficheros/package.json
COPY --from=build /app/paquetes/almacen-ficheros/dist /app/paquetes/almacen-ficheros/dist
COPY --from=build /app/paquetes/registro/package.json /app/paquetes/registro/package.json
COPY --from=build /app/paquetes/registro/dist /app/paquetes/registro/dist
# @dys/excel (exceljs) and @dys/identidad (jose, zod) have their own runtime dependencies.
COPY --from=prod-deps /app/paquetes/excel/node_modules /app/paquetes/excel/node_modules
COPY --from=build /app/paquetes/excel/package.json /app/paquetes/excel/package.json
COPY --from=build /app/paquetes/excel/dist /app/paquetes/excel/dist
COPY --from=prod-deps /app/paquetes/identidad/node_modules /app/paquetes/identidad/node_modules
COPY --from=build /app/paquetes/identidad/package.json /app/paquetes/identidad/package.json
COPY --from=build /app/paquetes/identidad/dist /app/paquetes/identidad/dist
COPY --from=build /app/apps/gestion-riesgos/dist ./dist
COPY --chmod=755 apps/gestion-riesgos/docker-entrypoint.sh ./
USER node
EXPOSE 8000
# Image does not ship wget or curl.
HEALTHCHECK --interval=10s --timeout=3s --retries=6 --start-period=5s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/healthz`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["./docker-entrypoint.sh"]

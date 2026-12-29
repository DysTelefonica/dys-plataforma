# Contexto de construcción: la raíz del monorepo.
#   docker build -f apps/no-conformidades/Dockerfile --build-arg APP_COMMIT=<sha> .
# node:24.24.0-slim (Node oficial). La huella es la del índice multiplataforma.
FROM node:24.24.0-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS node

FROM node AS base
RUN corepack enable
WORKDIR /app
# Solo los manifiestos de esta aplicación y de los paquetes compartidos de los
# que dependa: pnpm los necesita para resolver el lockfile congelado.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/no-conformidades/package.json apps/no-conformidades/
COPY paquetes/almacen-ficheros/package.json paquetes/almacen-ficheros/
COPY paquetes/correos/package.json paquetes/correos/
COPY paquetes/excel/package.json paquetes/excel/
COPY paquetes/registro/package.json paquetes/registro/
COPY paquetes/identidad/package.json paquetes/identidad/
COPY paquetes/ui/package.json paquetes/ui/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter no-conformidades-web...
COPY paquetes/almacen-ficheros paquetes/almacen-ficheros
COPY paquetes/correos paquetes/correos
COPY paquetes/excel paquetes/excel
COPY paquetes/registro paquetes/registro
COPY paquetes/identidad paquetes/identidad
COPY paquetes/ui paquetes/ui
COPY apps/no-conformidades apps/no-conformidades
RUN pnpm --filter no-conformidades-web build

FROM base AS prod-deps
RUN pnpm install --prod --frozen-lockfile --filter no-conformidades-web...

# Parte de la imagen de Node, no de `base`: sin corepack ni manifiestos del workspace.
FROM node AS runtime
ARG APP_COMMIT=dev
ARG APP_DESPLIEGUE=
ENV NODE_ENV=production \
    APP_COMMIT=${APP_COMMIT} \
    APP_DESPLIEGUE=${APP_DESPLIEGUE} \
    PORT=8000
WORKDIR /app/apps/no-conformidades
COPY --from=prod-deps /app/node_modules /app/node_modules
COPY --from=prod-deps /app/apps/no-conformidades/node_modules ./node_modules
# Node lee su `"type": "module"` para cargar `dist/`.
COPY apps/no-conformidades/package.json ./
# Los enlaces del workspace (node_modules/@dys/*) apuntan a /app/paquetes/<paquete>.
COPY --from=build /app/paquetes/almacen-ficheros/package.json /app/paquetes/almacen-ficheros/package.json
COPY --from=build /app/paquetes/almacen-ficheros/dist /app/paquetes/almacen-ficheros/dist
COPY --from=build /app/paquetes/correos/package.json /app/paquetes/correos/package.json
COPY --from=build /app/paquetes/correos/dist /app/paquetes/correos/dist
COPY --from=build /app/paquetes/registro/package.json /app/paquetes/registro/package.json
COPY --from=build /app/paquetes/registro/dist /app/paquetes/registro/dist
# `@dys/excel` (exceljs) y `@dys/identidad` (jose, zod) tienen dependencias propias: llevan también su node_modules.
COPY --from=prod-deps /app/paquetes/excel/node_modules /app/paquetes/excel/node_modules
COPY --from=build /app/paquetes/excel/package.json /app/paquetes/excel/package.json
COPY --from=build /app/paquetes/excel/dist /app/paquetes/excel/dist
COPY --from=prod-deps /app/paquetes/identidad/node_modules /app/paquetes/identidad/node_modules
COPY --from=build /app/paquetes/identidad/package.json /app/paquetes/identidad/package.json
COPY --from=build /app/paquetes/identidad/dist /app/paquetes/identidad/dist
COPY --from=build /app/apps/no-conformidades/dist ./dist
COPY --chmod=755 apps/no-conformidades/docker-entrypoint.sh ./
USER node
EXPOSE 8000
# La imagen no trae wget ni curl.
HEALTHCHECK --interval=10s --timeout=3s --retries=6 --start-period=5s \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/healthz`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
ENTRYPOINT ["./docker-entrypoint.sh"]

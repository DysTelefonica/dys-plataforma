# Contexto de construcción: la raíz del monorepo.
#   docker build -f apps/lanzadera/Dockerfile --build-arg APP_COMMIT=<sha> .
FROM node:24-slim AS base
RUN corepack enable
WORKDIR /app
# Solo los manifiestos de esta aplicación y de los paquetes compartidos de los
# que dependa (véase paquetes/README.md). El código de un paquete solo se copia
# (en `build`) si la aplicación lo usa al compilar; `@dys/pruebas-pg` solo lo usan
# las pruebas. `@dys/registro` (el registro estructurado) lo importa el servidor en
# ejecución: se compila a su `dist/` en `build` y `runtime` lleva ese `dist/`.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/lanzadera/package.json apps/lanzadera/
COPY paquetes/pruebas-pg/package.json paquetes/pruebas-pg/
COPY paquetes/ui/package.json paquetes/ui/
COPY paquetes/correos/package.json paquetes/correos/
COPY paquetes/identidad/package.json paquetes/identidad/
COPY paquetes/registro/package.json paquetes/registro/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter lanzadera-web...
COPY paquetes/ui paquetes/ui
COPY paquetes/correos paquetes/correos
COPY paquetes/identidad paquetes/identidad
COPY paquetes/registro paquetes/registro
COPY apps/lanzadera apps/lanzadera
RUN pnpm --filter lanzadera-web build

FROM base AS prod-deps
RUN pnpm install --prod --frozen-lockfile --filter lanzadera-web...

FROM base AS runtime
ARG APP_COMMIT=dev
ENV NODE_ENV=production \
    APP_COMMIT=${APP_COMMIT} \
    PORT=8000
WORKDIR /app/apps/lanzadera
COPY --from=prod-deps /app/node_modules /app/node_modules
COPY --from=prod-deps /app/apps/lanzadera/node_modules ./node_modules
# El servidor importa `@dys/correos` en ejecución: lleva su `dist/`; no tiene dependencias propias en ejecución.
COPY --from=build /app/paquetes/correos/package.json /app/paquetes/correos/package.json
COPY --from=build /app/paquetes/correos/dist /app/paquetes/correos/dist
# El servidor importa `@dys/identidad` en ejecución: lleva su `dist/` y sus propias dependencias.
COPY --from=prod-deps /app/paquetes/identidad/node_modules /app/paquetes/identidad/node_modules
COPY --from=build /app/paquetes/identidad/package.json /app/paquetes/identidad/package.json
COPY --from=build /app/paquetes/identidad/dist /app/paquetes/identidad/dist
# El enlace del workspace (node_modules/@dys/registro) apunta a /app/paquetes/registro.
COPY --from=build /app/paquetes/registro/package.json /app/paquetes/registro/package.json
COPY --from=build /app/paquetes/registro/dist /app/paquetes/registro/dist
COPY --from=build /app/apps/lanzadera/dist ./dist
COPY --from=build /app/apps/lanzadera/config ./config
COPY --chmod=755 apps/lanzadera/docker-entrypoint.sh ./
USER node
EXPOSE 8000
ENTRYPOINT ["./docker-entrypoint.sh"]

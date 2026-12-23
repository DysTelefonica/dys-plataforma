# Contexto de construcción: la raíz del monorepo.
#   docker build -f apps/expedientes/Dockerfile --build-arg APP_COMMIT=<sha> .
FROM node:24-slim AS base
RUN corepack enable
WORKDIR /app
# Solo los manifiestos de esta aplicación y de los paquetes compartidos de los
# que dependa (véase paquetes/README.md): pnpm los necesita para resolver el
# lockfile congelado. El código de un paquete solo se copia (en `build`) si la
# aplicación lo usa al compilar; `@dys/pruebas-pg` solo lo usan las pruebas.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/expedientes/package.json apps/expedientes/
COPY paquetes/pruebas-pg/package.json paquetes/pruebas-pg/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter expedientes-web...
COPY apps/expedientes apps/expedientes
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
COPY --from=build /app/apps/expedientes/dist ./dist
COPY --chmod=755 apps/expedientes/docker-entrypoint.sh ./
USER node
EXPOSE 8000
ENTRYPOINT ["./docker-entrypoint.sh"]

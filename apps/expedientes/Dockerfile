# Contexto de construcción: la raíz del monorepo.
#   docker build -f apps/expedientes/Dockerfile --build-arg APP_COMMIT=<sha> .
FROM node:24-slim AS base
RUN corepack enable
WORKDIR /app
# Solo los manifiestos de esta aplicación (y, cuando existan, de los paquetes
# compartidos de los que dependa: añada aquí su `COPY paquetes/<p>/package.json`).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/expedientes/package.json apps/expedientes/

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

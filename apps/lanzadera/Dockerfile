FROM node:24-slim AS base
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM base AS prod-deps
RUN pnpm install --prod --frozen-lockfile

FROM base AS runtime
ARG APP_COMMIT=dev
ENV NODE_ENV=production \
    APP_COMMIT=${APP_COMMIT} \
    PORT=8000
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --chmod=755 docker-entrypoint.sh ./
USER node
EXPOSE 8000
ENTRYPOINT ["./docker-entrypoint.sh"]

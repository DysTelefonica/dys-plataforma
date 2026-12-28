# Contexto de construcción: la raíz del monorepo.
#   docker build -f apps/servicios-comunes/Dockerfile --build-arg APP_COMMIT=<sha> .
FROM node:24-slim AS base
RUN corepack enable
WORKDIR /app
# Solo los manifiestos de esta aplicación y de los paquetes compartidos de los
# que dependa: pnpm los necesita para resolver el lockfile congelado. El código
# de un paquete solo se copia (en `build`) si la aplicación lo usa al compilar;
# `@dys/pruebas-pg` y `@dys/ui` no se copian (pruebas y hojas de estilo).
# `@dys/almacen-ficheros`, `@dys/registro` y `@dys/identidad` los importa el
# servidor en ejecución: se compilan a su `dist/` en `build` y `runtime` lleva
# ese `dist/`.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/servicios-comunes/package.json apps/servicios-comunes/
COPY paquetes/pruebas-pg/package.json paquetes/pruebas-pg/
COPY paquetes/ui/package.json paquetes/ui/
COPY paquetes/almacen-ficheros/package.json paquetes/almacen-ficheros/
COPY paquetes/registro/package.json paquetes/registro/
COPY paquetes/identidad/package.json paquetes/identidad/

FROM base AS build
RUN pnpm install --frozen-lockfile --filter servicios-comunes...
COPY paquetes/ui paquetes/ui
COPY paquetes/almacen-ficheros paquetes/almacen-ficheros
COPY paquetes/registro paquetes/registro
COPY paquetes/identidad paquetes/identidad
COPY apps/servicios-comunes apps/servicios-comunes
RUN pnpm --filter servicios-comunes build
# El CLI de las IA (un solo fichero para Node) sale en dist/cli/desarrollo.cjs; esbuild es una dependencia declarada.
# El mismo paso genera dist/cli/dys.cjs y su dist/cli/version.json (versión y sha256), que el servidor publica.
RUN pnpm --filter servicios-comunes cli:build

FROM base AS prod-deps
RUN pnpm install --prod --frozen-lockfile --filter servicios-comunes...

FROM base AS runtime
ARG APP_COMMIT=dev
ENV NODE_ENV=production \
    APP_COMMIT=${APP_COMMIT} \
    PORT=8000
WORKDIR /app/apps/servicios-comunes
COPY --from=prod-deps /app/node_modules /app/node_modules
COPY --from=prod-deps /app/apps/servicios-comunes/node_modules ./node_modules
# Los enlaces del workspace (node_modules/@dys/*) apuntan a /app/paquetes/<paquete>.
COPY --from=build /app/paquetes/almacen-ficheros/package.json /app/paquetes/almacen-ficheros/package.json
COPY --from=build /app/paquetes/almacen-ficheros/dist /app/paquetes/almacen-ficheros/dist
COPY --from=build /app/paquetes/registro/package.json /app/paquetes/registro/package.json
COPY --from=build /app/paquetes/registro/dist /app/paquetes/registro/dist
# `@dys/identidad` tiene dependencias propias (jose, zod): lleva también su node_modules.
COPY --from=prod-deps /app/paquetes/identidad/node_modules /app/paquetes/identidad/node_modules
COPY --from=build /app/paquetes/identidad/package.json /app/paquetes/identidad/package.json
COPY --from=build /app/paquetes/identidad/dist /app/paquetes/identidad/dist
# `dist` lleva también el CLI de clientes de las máquinas (`node dist/server/clientes-cli.js <orden>`) y el CLI
# `desarrollo` de las IA, ya empaquetado (`dist/cli/desarrollo.cjs`), y `dys` con su `version.json`: el servidor
# solo publica estos dos últimos, en `/descargas/dys/` (`/desarrollo/descargas/dys/` tras la puerta).
COPY --from=build /app/apps/servicios-comunes/dist ./dist
# Los catálogos de funciones se leen al arrancar.
COPY apps/servicios-comunes/catalogo ./catalogo
COPY --chmod=755 apps/servicios-comunes/docker-entrypoint.sh ./
USER node
EXPOSE 8000
ENTRYPOINT ["./docker-entrypoint.sh"]

FROM node:24 AS dependencies
WORKDIR /app

COPY package.json pnpm-lock.yaml ./
RUN corepack pnpm install --frozen-lockfile

FROM dependencies AS web-build
ENV NEXT_TELEMETRY_DISABLED=1

COPY next.config.ts next-env.d.ts tsconfig.json ./
COPY public ./public
COPY src ./src
RUN corepack pnpm build

FROM node:24 AS web-dependencies
WORKDIR /app

COPY package.json pnpm-lock.yaml ./
RUN corepack pnpm install --prod --frozen-lockfile

FROM dependencies AS migrate
COPY tsconfig.json ./
COPY scripts/migrate.ts scripts/migrate-dish-names.ts scripts/dish-name-backfill.ts scripts/load-env.ts ./scripts/
COPY src/server ./src/server
COPY src/entities/puzzle/model ./src/entities/puzzle/model
COPY src/shared/lib ./src/shared/lib
COPY drizzle ./drizzle

USER node
CMD ["node", "--import", "tsx", "scripts/migrate.ts"]

FROM node:24 AS web
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1

COPY --from=web-dependencies /app/node_modules ./node_modules
COPY --from=web-build /app/package.json /app/next.config.ts ./
COPY --from=web-build /app/public ./public
COPY --from=web-build --chown=node:node /app/.next ./.next

USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3000"]

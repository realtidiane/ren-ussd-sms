# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
# node_modules complet conservé : le CLI Prisma (migrate deploy) et ts-node (seed) en ont besoin au démarrage.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY package.json tsconfig.json ./
EXPOSE 3000
USER node
# Migrations appliquées avant le démarrage ; WEB_CONCURRENCY = nombre de processus Node (voir src/cluster.ts).
CMD ["sh", "-c", "npx prisma migrate deploy && exec node dist/cluster.js"]

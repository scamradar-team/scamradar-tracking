# Imagen de scamradar-tracking. Compila en una etapa y ejecuta solo lo necesario en otra.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# npm ci ejecuta postinstall (prisma generate), por eso el esquema se copia antes.
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node prisma.config.ts package.json ./
COPY --chown=node:node contracts ./contracts
USER node
# Aplica migraciones pendientes y luego inicia. Tracking no expone puertos.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]

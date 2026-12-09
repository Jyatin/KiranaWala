# Stage 1: Install production dependencies cleanly
FROM node:20-alpine AS deps
WORKDIR /app
COPY server/package*.json ./
RUN npm ci --omit=dev

# Stage 2: Minimal production runtime
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY --from=deps /app/node_modules ./node_modules
COPY server ./
COPY views ./views

RUN chown -R node:node /app
USER node

EXPOSE 3000

CMD ["node", "server.js"]

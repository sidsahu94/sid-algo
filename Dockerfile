FROM node:22-bookworm-slim AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY packages/engine/package.json ./packages/engine/
COPY packages/shared/package.json ./packages/shared/

RUN npm ci --workspaces --include-workspace-root=true

COPY . .
RUN npm run build && npm prune --omit=dev --workspaces --include-workspace-root=true

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5000
ENV HOST=0.0.0.0
ENV KRONOS_AUTO_START=true

RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv wget ca-certificates \
  && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/backend ./backend
COPY --from=builder /app/database ./database
COPY --from=builder /app/frontend/dist ./frontend/dist
COPY --from=builder /app/frontend/package.json ./frontend/package.json
COPY --from=builder /app/services/kronos ./services/kronos

RUN python3 -m venv /app/services/kronos/.venv \
  && /app/services/kronos/.venv/bin/pip install --no-cache-dir --upgrade pip \
  && /app/services/kronos/.venv/bin/pip install --no-cache-dir -r /app/services/kronos/requirements.txt \
  && chown -R node:node /app

USER node
EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s CMD wget -qO- http://127.0.0.1:5000/api/healthz || exit 1

CMD ["node", "backend/src/server.js"]

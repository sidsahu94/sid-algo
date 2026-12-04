FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY packages/engine/package.json ./packages/engine/
COPY packages/shared/package.json ./packages/shared/

RUN npm install --workspaces --include-workspace-root=true

COPY . .
RUN npm run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=5000
ENV HOST=0.0.0.0

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/backend ./backend
COPY --from=builder /app/database ./database
COPY --from=builder /app/frontend/dist ./frontend/dist
COPY --from=builder /app/frontend/package.json ./frontend/package.json

EXPOSE 5000
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s CMD wget -qO- http://127.0.0.1:5000/api/healthz || exit 1

CMD ["node", "backend/src/server.js"]

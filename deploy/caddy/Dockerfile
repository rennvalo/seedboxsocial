# Production web image: build the React app, then serve it with Caddy.
# Build context is the repository root (see docker-compose.prod.yml).
FROM node:24-slim AS web
WORKDIR /app
COPY apps/web/package*.json ./
RUN npm ci --no-audit --no-fund
COPY apps/web ./
ARG VITE_DEFAULT_DEMO=false
ENV VITE_DEFAULT_DEMO=${VITE_DEFAULT_DEMO}
RUN npm run build

FROM caddy:2-alpine
# deploy/caddy/Caddyfile (direct public IP) or deploy/caddy/Caddyfile.tunnel (Cloudflare Tunnel)
ARG CADDYFILE=deploy/caddy/Caddyfile
COPY ${CADDYFILE} /etc/caddy/Caddyfile
COPY --from=web /app/dist /srv/web

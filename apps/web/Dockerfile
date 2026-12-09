FROM node:24-slim AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-audit --no-fund

# Dev server (source is bind-mounted over /app; node_modules lives in a volume).
FROM base AS dev
COPY . .
EXPOSE 5173
CMD ["sh", "-c", "npm install --no-audit --no-fund --loglevel=error && npm run dev"]

# Static production build → /app/dist
FROM base AS build
COPY . .
RUN npm run build

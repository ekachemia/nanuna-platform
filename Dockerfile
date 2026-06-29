# Nanuna API (NestJS) — container image for Fly.io.
# Build context is the REPO ROOT (pnpm workspace). The API does not import
# @nanuna/types at runtime, so we install only the api package + its deps.

# Node 22 (not 20): @supabase/supabase-js v2 initializes a Realtime client that
# needs a native WebSocket constructor, which only exists in Node >= 22.
FROM node:22-slim
RUN corepack enable
WORKDIR /repo

# Full workspace is copied (small — .dockerignore strips node_modules/dist/etc),
# so --frozen-lockfile can validate against pnpm-lock.yaml. The --filter limits
# the actual install to @nanuna/api and its dependencies only.
COPY . .
RUN pnpm install --frozen-lockfile --filter @nanuna/api...
RUN pnpm --filter @nanuna/api build

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080
WORKDIR /repo/services/api
CMD ["node", "dist/main.js"]

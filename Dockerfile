# syntax=docker/dockerfile:1
# Two minimal images from one build (threat T9):
#   app    — Next.js standalone server
#   worker — background jobs and migrations, bundled into single files (no node_modules),
#            plus poppler to render PDFs to images before any model reads them (disarm)
# Both run as a non-root user. The app is distroless (no shell, no package manager).

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Placeholder values for the build step only: this stage is not shipped, and real
# secrets are injected at runtime. The server refuses to start without them.
RUN BETTER_AUTH_SECRET=build-only-placeholder-never-used-at-runtime-0000 \
    BETTER_AUTH_URL=http://localhost:3000 \
    npm run build && npm run build:worker

FROM gcr.io/distroless/nodejs22-debian12:nonroot AS app
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=nonroot:nonroot /app/.next/standalone ./
COPY --from=build --chown=nonroot:nonroot /app/.next/static ./.next/static
USER nonroot
EXPOSE 3000
CMD ["server.js"]

FROM node:22-bookworm-slim AS worker
# poppler-utils: pdftoppm for content disarm; util-linux (prlimit) caps the renderer's memory.
RUN apt-get update \
 && apt-get install -y --no-install-recommends poppler-utils \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production DISARM=on
COPY --from=build /app/dist ./dist
COPY --from=build /app/migrations ./migrations
USER node
# Migrations: docker run <image> node dist/scripts/migrate.mjs
CMD ["node", "dist/src/worker/index.mjs"]

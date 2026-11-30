# syntax=docker/dockerfile:1
# Four minimal images from one build (threat T9), one per trust zone:
#   app        — Next.js standalone server
#   worker     — background jobs and migrations; holds tenant keys, so it does NOT contain
#                any PDF parser (rendering is delegated to the sandbox through SANDBOX_URL)
#   sandbox    — renders untrusted PDFs with poppler; holds no secret at all
#   extraction — calls the AI model; holds only the AI key
#   postgres   — upstream PostgreSQL, re-published so that it is scanned and signed too
# All run as non-root. Everything but the sandbox is distroless (no shell, no package manager).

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

FROM gcr.io/distroless/nodejs22-debian12:nonroot AS worker
WORKDIR /app
ENV NODE_ENV=production DISARM=on
COPY --from=build /app/dist/src/worker ./dist/src/worker
COPY --from=build /app/dist/scripts ./dist/scripts
COPY --from=build /app/migrations ./migrations
USER nonroot
# Migrations: docker run <image> dist/scripts/migrate.mjs
CMD ["dist/src/worker/index.mjs"]

FROM node:22-bookworm-slim AS sandbox
# poppler-utils: pdftoppm; prlimit (util-linux, already in the base image) caps its memory.
RUN apt-get update \
 && apt-get install -y --no-install-recommends poppler-utils \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production PORT=8081
COPY --from=build /app/dist/src/services/sandbox.mjs ./sandbox.mjs
USER node
EXPOSE 8081
CMD ["node", "sandbox.mjs"]

FROM gcr.io/distroless/nodejs22-debian12:nonroot AS extraction
WORKDIR /app
ENV NODE_ENV=production PORT=8082
COPY --from=build /app/dist/src/services/extraction.mjs ./extraction.mjs
USER nonroot
EXPOSE 8082
CMD ["extraction.mjs"]

# PostgreSQL, re-published through our pipeline: scanned by Trivy, signed by CI, so the
# cluster's admission policy can require signatures on every image, the database included.
# Hardened: gosu (a Go binary, only used to drop root) is removed; the pod runs as the
# postgres user from the start (runAsUser 70), so nothing in the image needs root.
FROM postgres:16-alpine AS postgres
RUN rm -f /usr/local/bin/gosu
USER postgres

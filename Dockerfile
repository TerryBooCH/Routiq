# syntax=docker/dockerfile:1.7
FROM node:22-bookworm-slim AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && apt-get clean
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# DATABASE_URL is only needed so `prisma generate` can parse the schema; no connection is made at build time.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npx prisma generate && npx next build

FROM base AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 UPLOAD_DIR=/data/uploads
RUN useradd --system --uid 1001 --create-home routiq && mkdir -p /data/uploads && chown -R routiq /data
COPY --from=build --chown=routiq /app/.next/standalone ./
COPY --from=build --chown=routiq /app/.next/static ./.next/static
COPY --from=build --chown=routiq /app/public ./public
# Prisma CLI (with all of its own dependencies) in an isolated folder, used only for `migrate deploy` at start-up
COPY --from=build --chown=routiq /app/prisma ./prisma
RUN mkdir /prisma-cli && cd /prisma-cli && npm init -y > /dev/null && npm install --no-audit --no-fund prisma@6.19.3 && chown -R routiq /prisma-cli
COPY --from=build --chown=routiq /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build --chown=routiq /app/node_modules/@prisma ./node_modules/@prisma
COPY --chown=routiq deploy/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
USER routiq
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=5 CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/entrypoint.sh"]
CMD ["node", "server.js"]

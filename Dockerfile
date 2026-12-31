# One file, four images: api, migrate, web and contracts (see `target` in the compose files).
FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@10.28.0
WORKDIR /app

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY contracts/package.json contracts/
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

FROM deps AS app-deps
RUN pnpm install --frozen-lockfile --filter "@trustchain/api..." --filter "@trustchain/web..."

FROM app-deps AS api-build
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @trustchain/shared build && pnpm --filter @trustchain/api build
RUN pnpm --filter @trustchain/api deploy --prod --legacy /out && cp -r apps/api/dist /out/

FROM api-build AS migrate
WORKDIR /app/apps/api
CMD ["npx", "prisma", "migrate", "deploy"]

FROM node:22-bookworm-slim AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=api-build --chown=node:node /out ./
RUN mkdir /data && chown node:node /data
USER node
ENV DATA_DIR=/data
VOLUME /data
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:4000/api/v1/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]

FROM app-deps AS web-build
ARG NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID=""
ARG NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL=""
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @trustchain/shared build && pnpm --filter @trustchain/web build

FROM node:22-bookworm-slim AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=web-build --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=web-build --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "apps/web/server.js"]

# Local use only: deploys the contracts to the compose blockchain.
FROM ghcr.io/foundry-rs/foundry:v1.5.1 AS foundry
FROM node:22-bookworm AS contracts
RUN npm install -g pnpm@10.28.0
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY contracts/package.json contracts/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "@trustchain/contracts"
COPY --from=foundry /usr/local/bin/forge /usr/local/bin/forge
COPY contracts contracts
WORKDIR /app/contracts
RUN forge build

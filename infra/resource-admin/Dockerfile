FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs tsconfig.base.json lingui.config.ts ./
COPY patches ./patches
COPY packages ./packages
COPY apps/resource-admin ./apps/resource-admin
RUN pnpm install --frozen-lockfile --ignore-scripts --filter @rakazo/resource-admin --filter @rakazo/ui-web --filter @rakazo/core --filter @rakazo/contracts --filter @rakazo/ui-tokens
RUN pnpm --filter @rakazo/resource-admin build

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app/apps/resource-admin/dist ./dist
RUN install -d -m 700 -o node -g node /data
USER node
EXPOSE 3184
CMD ["node", "dist/server.js"]

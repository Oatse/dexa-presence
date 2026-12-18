FROM node:26-slim AS build
WORKDIR /workspace
RUN npm install --global pnpm@12.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api-gateway/package.json apps/api-gateway/package.json
COPY apps/workforce-service/package.json apps/workforce-service/package.json
COPY apps/attendance-service/package.json apps/attendance-service/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN pnpm install --frozen-lockfile
COPY tsconfig.base.json ./
COPY apps/ apps/
COPY packages/ packages/
RUN pnpm build

FROM build AS service-deploy
ARG APP
RUN pnpm deploy --filter "${APP}" --prod --legacy /deploy

FROM node:26-slim AS service
ENV NODE_ENV=production
WORKDIR /app
COPY --from=service-deploy --chown=node:node /deploy/ ./
RUN mkdir -p /var/lib/dexa/photos && chown node:node /var/lib/dexa/photos && chmod 700 /var/lib/dexa/photos
USER node
CMD ["node", "dist/main.js"]

FROM nginx:1.30.9-alpine AS web
COPY infrastructure/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/web/dist/ /usr/share/nginx/html/

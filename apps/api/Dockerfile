# API, indexer, keeper and webhook sender. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t recurpay-api .
FROM node:22-slim AS build
WORKDIR /app
RUN npm install -g pnpm@10.28.0
COPY . .
RUN pnpm install --frozen-lockfile --filter @recurpay/api... \
 && pnpm --filter @recurpay/sdk --filter @recurpay/api build \
 && pnpm --filter @recurpay/api --prod --legacy deploy /out

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out ./
COPY deployments ./deployments
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]

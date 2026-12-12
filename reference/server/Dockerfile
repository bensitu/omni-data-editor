FROM node:24-bookworm-slim
WORKDIR /app
RUN npm install --global pnpm@11.25.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
COPY reference/server/package.json ./reference/server/
RUN pnpm --filter order-service install --prod --frozen-lockfile --ignore-scripts
COPY reference/server/src ./reference/server/src
COPY reference/server/migrations ./reference/server/migrations
WORKDIR /app/reference/server
ENV HOST=0.0.0.0
USER node
EXPOSE 3000
CMD ["node", "src/server.ts"]

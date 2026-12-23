# The API image. Built from the repository root: docker build -f server/Dockerfile .
FROM node:22-alpine AS build
WORKDIR /app
# Manifests first, so dependency installs are cached until a package.json changes.
# The client manifest is copied only because the lockfile lists it; its packages are not installed.
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --workspace shared --workspace server
COPY shared shared
COPY server server
RUN npm run build -w shared && npm run build -w server \
  && npm prune --omit=dev --workspace shared --workspace server

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/shared/package.json shared/
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/server/package.json server/
COPY --from=build /app/server/dist server/dist
# Never run as root inside the container.
USER node
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["node", "server/dist/index.js"]

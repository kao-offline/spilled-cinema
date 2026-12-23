# Spilled Cinema: pages, accounts and your videos in one process.
# Build from the folder above, `spilled/`:
#   docker build -f core/Dockerfile -t spilled-cinema .
FROM node:22-alpine AS build
WORKDIR /srv/spilled

COPY core/package.json core/package-lock.json core/
RUN npm --prefix core ci --no-audit --no-fund
COPY core/tsconfig.json core/tsconfig.build.json core/
COPY core/src core/src
RUN npm --prefix core run build && npm --prefix core prune --omit=dev && chmod +x core/dist/cli.js

COPY media/package.json media/package-lock.json media/
RUN npm --prefix media ci --no-audit --no-fund
COPY media/tsconfig.json media/tsconfig.build.json media/
COPY media/src media/src
RUN npm --prefix media run build && npm --prefix media prune --omit=dev

COPY app/package.json app/package-lock.json app/
RUN npm --prefix app ci --no-audit --no-fund
COPY app app
RUN npm --prefix app run build

FROM node:22-alpine
WORKDIR /srv/spilled
COPY --from=build /srv/spilled/core/package.json core/
COPY --from=build /srv/spilled/core/node_modules core/node_modules
COPY --from=build /srv/spilled/core/dist core/dist
COPY --from=build /srv/spilled/media/package.json media/
COPY --from=build /srv/spilled/media/node_modules media/node_modules
COPY --from=build /srv/spilled/media/dist media/dist
# The build holds everything the pages need, so the app has no node_modules here.
COPY --from=build /srv/spilled/app/package.json app/
COPY --from=build /srv/spilled/app/server app/server
COPY --from=build /srv/spilled/app/build app/build
RUN ln -s /srv/spilled/core/dist/cli.js /usr/local/bin/spilled-data \
 && mkdir -p /data/state /data/downloads /media && chown -R node:node /data

ENV NODE_ENV=production \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning \
    HOST=0.0.0.0 \
    PORT=3030 \
    SPILLED_DATA_PATH=/data/state \
    SPILLED_VAULT_PATH=/data/downloads \
    SPILLED_MEDIA_ROOT=/media
VOLUME /data
EXPOSE 3030
USER node
WORKDIR /srv/spilled/app
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -qO /dev/null "http://127.0.0.1:${PORT}/health/live" || exit 1
CMD ["node", "server/index.ts"]

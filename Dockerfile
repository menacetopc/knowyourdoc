# KnowYourDoc container image
# Small, non-root, production dependencies only. Built and published by .github/workflows/docker.yml.
FROM node:25-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

FROM node:25-alpine
LABEL org.opencontainers.image.title="KnowYourDoc" \
      org.opencontainers.image.description="Self-hosted IT knowledge base with privacy check, MFA and Claude MCP connector" \
      org.opencontainers.image.source="https://github.com/menacetopc/knowyourdoc" \
      org.opencontainers.image.licenses="AGPL-3.0-only"
# Security updates for the base system at build time. npm, npx and corepack
# are not needed at runtime: removing them drops their bundled packages
# (tar, cross-spawn, ...) and with them most image CVE findings.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json server.js ./
COPY server ./server
COPY public ./public
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/healthz >/dev/null || exit 1
CMD ["node", "server.js"]

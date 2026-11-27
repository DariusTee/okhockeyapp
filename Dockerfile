FROM node:24-bookworm-slim AS mobile
WORKDIR /project/mobile
COPY mobile/package*.json ./
RUN npm ci
COPY mobile/index.html mobile/vite.config.mjs ./
COPY mobile/public ./public
COPY mobile/src ./src
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /project
COPY backend/package*.json ./backend/
RUN npm ci --omit=dev --prefix backend && mkdir runtime && chown node:node runtime
COPY backend ./backend
COPY --from=mobile /project/mobile/dist ./mobile/dist
USER node
ENV HOST=0.0.0.0 PORT=4173 DATABASE_PATH=/project/runtime/hockey.sqlite
EXPOSE 4173
CMD ["node","backend/server.mjs"]


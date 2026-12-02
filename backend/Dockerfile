FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server.js access.js core.js migrate.js ./
COPY sql ./sql
USER node
EXPOSE 8080
CMD ["node","server.js"]

FROM node:20-alpine
WORKDIR /app
RUN apk add --no-cache wget

COPY shared/ ./shared/
COPY services/api-gateway/package*.json ./
RUN npm install
COPY services/api-gateway/ ./

EXPOSE 4000
CMD ["npx", "ts-node", "-r", "tsconfig-paths/register", "src/index.ts"]

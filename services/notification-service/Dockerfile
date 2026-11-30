FROM node:20-alpine
WORKDIR /app
RUN apk add --no-cache wget

COPY shared/ ./shared/
COPY services/notification-service/package*.json ./
RUN npm install
COPY services/notification-service/ ./

EXPOSE 4005
CMD ["npx", "ts-node", "-r", "tsconfig-paths/register", "src/index.ts"]

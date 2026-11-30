FROM node:20-alpine
WORKDIR /app
RUN apk add --no-cache wget

COPY shared/ ./shared/
COPY services/hotel-service/package*.json ./
RUN npm install
COPY services/hotel-service/ ./

EXPOSE 4002
CMD ["npx", "ts-node", "-r", "tsconfig-paths/register", "src/index.ts"]

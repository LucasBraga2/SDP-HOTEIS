FROM node:20-alpine
WORKDIR /app
RUN apk add --no-cache wget

COPY shared/ ./shared/
COPY services/payment-service/package*.json ./
RUN npm install
COPY services/payment-service/ ./

EXPOSE 4004
CMD ["npx", "ts-node", "-r", "tsconfig-paths/register", "src/index.ts"]

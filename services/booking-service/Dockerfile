FROM node:20-alpine
WORKDIR /app
RUN apk add --no-cache wget

COPY shared/ ./shared/
COPY services/booking-service/package*.json ./
RUN npm install
COPY services/booking-service/ ./

EXPOSE 4003
CMD ["npx", "ts-node", "-r", "tsconfig-paths/register", "src/index.ts"]

FROM node:20-alpine
WORKDIR /app
RUN apk add --no-cache wget

# Copy shared types
COPY shared/ ./shared/

# Copy service files and install dependencies
COPY services/auth-service/package*.json ./
RUN npm install

COPY services/auth-service/ ./

EXPOSE 4001
CMD ["npx", "ts-node", "-r", "tsconfig-paths/register", "src/index.ts"]

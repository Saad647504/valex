FROM node:18

# Install OpenSSL for Prisma
RUN apt-get update -y && apt-get install -y openssl

WORKDIR /app

# Copy package files
COPY package*.json ./
COPY tsconfig.json ./
COPY prisma/ ./prisma/

# Install dependencies
RUN npm ci

# Copy source code
COPY src/ ./src/

# Generate the Prisma client and compile TypeScript to dist/
RUN npx prisma generate
RUN npm run build

# Expose port
EXPOSE 8080

# Migrations run once before the process starts listening, never while
# it's already serving traffic (see src/server.ts, which only listens).
CMD ["sh", "-c", "npx prisma migrate deploy && npm start"]
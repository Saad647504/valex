# Backend Dockerfile
FROM node:22-alpine AS deps
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci --omit=dev

FROM node:22-alpine AS builder
WORKDIR /app
COPY backend ./backend
WORKDIR /app/backend
# npm run build (not a bare `tsc`) - the build also runs tsc-alias,
# which rewrites the @/ path aliases every source file uses into real
# relative imports. Skipping it left dist/ requiring a package named
# "@" that doesn't exist, crashing on the very first import.
RUN npm ci && npx prisma generate && npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/backend/dist ./dist
COPY --from=builder /app/backend/package*.json ./
COPY --from=builder /app/backend/prisma ./prisma
RUN npm ci --omit=dev && npx prisma generate
EXPOSE 5001
CMD ["sh", "-c", "npx prisma migrate deploy && npm start"]

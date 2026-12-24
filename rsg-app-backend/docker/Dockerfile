# ─── Multi-stage Dockerfile for RSG Backend API ───────────────────────────────

# Stage 1: Build TypeScript into production bundle
FROM node:22-bookworm-slim AS builder

ENV TZ=UTC
WORKDIR /app

# Install OpenSSL for Prisma engine binary
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

# Install all dependencies for compilation
COPY package*.json ./
COPY prisma ./prisma/
RUN npm ci

# Generate Prisma Client
RUN npx prisma generate

# Copy source code and build TypeScript
COPY tsconfig.json ./
COPY src ./src/
RUN npm run build

# ─── Stage 2: Production Runner ──────────────────────────────────────────────
FROM node:22-bookworm-slim AS runner

WORKDIR /app

# Install runtime dependencies: OpenSSL (Prisma), netcat-traditional (health probe), curl (healthcheck)
RUN apt-get update && apt-get install -y \
    openssl \
    netcat-traditional \
    curl \
    && rm -rf /var/lib/apt/lists/*

ENV TZ=UTC
ENV NODE_ENV=development
ENV PORT=4000

# Copy package manifests and Prisma schema
COPY package*.json ./
COPY prisma ./prisma/

# Install dependencies needed at runtime (including prisma and tsx for seeding/migrations)
RUN npm ci

# Generate Prisma Client for runner environment
RUN npx prisma generate

# Copy compiled JavaScript output from builder stage
COPY --from=builder /app/dist ./dist

# Create uploads storage directories
RUN mkdir -p /app/uploads/employees /app/uploads/clients /app/uploads/documents

# Copy entrypoint script from docker/ folder
COPY docker/entrypoint.sh ./
RUN chmod +x entrypoint.sh && sed -i 's/\r$//' entrypoint.sh

EXPOSE 4000

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD curl -f http://localhost:4000/health || exit 1

ENTRYPOINT ["/app/entrypoint.sh"]
CMD ["node", "dist/server.js"]

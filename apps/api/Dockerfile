# Build from the repository root: docker compose --profile app build api
FROM node:24-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --workspace apps/api
COPY apps/api apps/api
WORKDIR /app/apps/api
# Generating the client needs a URL to be set, not a reachable database.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npx prisma generate && npm run build
EXPOSE 3001
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/src/main"]

#!/bin/sh
set -e

echo "=========================================="
echo "🛡️  RSG Backend Container Starting"
echo "=========================================="

echo "⏳ Waiting for MySQL database (rsg-db:3306)..."
MAX_TRIES=60
COUNT=0

while ! nc -z rsg-db 3306; do
  COUNT=$((COUNT + 1))
  if [ $COUNT -ge $MAX_TRIES ]; then
    echo "❌ Timed out waiting for MySQL database!"
    exit 1
  fi
  echo "   Waiting for database connection... ($COUNT/$MAX_TRIES)"
  sleep 2
done

echo "✅ MySQL database is reachable on port 3306!"
sleep 2

echo "📦 Applying database migrations (prisma migrate deploy)..."
npx prisma migrate deploy || true

echo "🔄 Ensuring schema is fully synchronized..."
npx prisma db push --skip-generate || true

echo "🌱 Ensuring initial database baseline seeds..."
npm run seed || echo "⚠️ Seed script completed or was already applied."

echo "🚀 Starting RSG Backend Server..."
exec "$@"

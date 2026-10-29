# Arranca la app compilada contra Postgres local (TLS) y el simulador de fake.cjs. Variables ficticias, nunca reales.
# Uso: PG_DIR=<dir con ca.crt> STATE=<dir con jwt> bash start.sh   (NODE_OPTIONS opcional, p. ej. --max-old-space-size=320)
export DATABASE_URL="postgresql://postgres@localhost:55432/postgres"
export SUPABASE_DB_CA_CERT="$(cat "$PG_DIR/ca.crt")"
export JWT_SECRET="$(cat "$STATE/jwt")"
export PROVET_BASE_URL="http://127.0.0.1:9101/api/0/" PROVET_TOKEN_URL="http://127.0.0.1:9101/oauth/token/" PROVET_CLIENT_ID=x PROVET_CLIENT_SECRET=y
export SIIGO_API_BASE_URL="http://127.0.0.1:9102" SIIGO_USERNAME="mem@ejemplo.co" SIIGO_ACCESS_KEY=k SIIGO_PARTNER_ID=FactVetMem CRON_SECRET=c
cd "$(dirname "$0")/../.."
exec node node_modules/next/dist/bin/next start -p 3100

# Medición de memoria para Render Starter (docs/AUDIT_REPORT.md §21). Requisitos: `env -u NODE_ENV npx next build` hecho,
# Postgres 16 local con TLS en :55432 (ver docs/ui/captura/README.md), `schema.ts` corrido, `seed.ts` corrido con JWT_SECRET = $STATE/jwt y su salida
# guardada en $STATE/tokens.json, y `node fake.cjs &` levantado.
# Uso: PG_DIR=... STATE=... bash run.sh <etiqueta> "<NODE_OPTIONS>"
# Fases: arranque 30 s → normal (5 PCs) 240 s → pico (25 clientes a 4x) 120 s → reposo 30 s. Salida en $STATE.
H="$(cd "$(dirname "$0")" && pwd)"; T=$1
(NODE_OPTIONS="$2" bash "$H/start.sh" > "$STATE/next-$T.log" 2>&1 &)
sleep 5
bash "$H/mon.sh" > "$STATE/rss-$T.csv" &
MON=$!
echo "boot $(date +%s)" > "$STATE/phases-$T"
sleep 30
echo "normal $(date +%s)" >> "$STATE/phases-$T"
node "$H/load.cjs" "$STATE/tokens.json" normal 240 > "$STATE/normal-$T.json"
echo "pico $(date +%s)" >> "$STATE/phases-$T"
node "$H/load.cjs" "$STATE/tokens.json" pico 120 > "$STATE/pico-$T.json"
echo "reposo $(date +%s)" >> "$STATE/phases-$T"
sleep 30
echo "fin $(date +%s)" >> "$STATE/phases-$T"
kill $MON; pkill -f next-server

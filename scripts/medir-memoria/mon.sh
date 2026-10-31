# RSS (KB) del proceso next-server cada segundo: epoch,rss_kb
while true; do
  P=$(pgrep -f "next-server" | head -1)
  R=0; [ -n "$P" ] && R=$(ps -o rss= -p $P | tr -d ' ')
  echo "$(date +%s),${R:-0}"
  sleep 1
done

#!/bin/bash
# F5 windowed: Redis fault injection with time-window tracking
set -uo pipefail

cd "$(dirname "$0")/.."
RESULTS_DIR="resultados"
COMPOSE="docker compose"

echo "=== F5 Windowed Test ==="
echo "Starting k6 at $(date +%H:%M:%S)"
TEST_START=$(date +%s)
FAULT_START=40
FAULT_END=100

# Start k6 in background
k6 run \
  -e BASE_URL=http://localhost/api \
  -e TEST_START="$TEST_START" \
  -e FAULT_START="$FAULT_START" \
  -e FAULT_END="$FAULT_END" \
  -e SUMMARY_PATH="$RESULTS_DIR/e3_f5_v2.json" \
  --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
  tests/scenarios/f5-windowed.js &
K6_PID=$!

# Wait until fault window
sleep "$FAULT_START"
STOP_TIME=$(date +%H:%M:%S)
echo "Stopping Redis at $STOP_TIME"
$COMPOSE stop redis 2>&1
echo "Redis stopped at $STOP_TIME" > "$RESULTS_DIR/e3_f5_v2_fault.txt"

# Wait for fault duration (FAULT_END - FAULT_START = 60s)
FAULT_DURATION=$((FAULT_END - FAULT_START))
sleep "$FAULT_DURATION"
RESTART_TIME=$(date +%H:%M:%S)
echo "Restarting Redis at $RESTART_TIME"
$COMPOSE start redis 2>&1
echo "Redis restarted at $RESTART_TIME" >> "$RESULTS_DIR/e3_f5_v2_fault.txt"

# Wait for k6 to finish
wait $K6_PID || true
echo "k6 finished at $(date +%H:%M:%S)"

# Check bookings created during the fault window
FAULT_START_TS=$(date -v+"${FAULT_START}S" -j -f "%s" "$TEST_START" +"%Y-%m-%d %H:%M:%S" 2>/dev/null || date -d "@$((TEST_START + FAULT_START))" +"%Y-%m-%d %H:%M:%S")
FAULT_END_TS=$(date -v+"${FAULT_END}S" -j -f "%s" "$TEST_START" +"%Y-%m-%d %H:%M:%S" 2>/dev/null || date -d "@$((TEST_START + FAULT_END))" +"%Y-%m-%d %H:%M:%S")

echo "=== Bookings created during Redis fault window ==="
echo "Window: $FAULT_START_TS to $FAULT_END_TS"
docker exec postgres psql -U hotel_admin -d hotel_reservation -c "
  SELECT COUNT(*) AS bookings_during_fault,
         COUNT(*) FILTER (WHERE status = 'pendente') AS pendente,
         COUNT(*) FILTER (WHERE status = 'confirmada') AS confirmada,
         COUNT(*) FILTER (WHERE status = 'cancelada') AS cancelada
  FROM bookings
  WHERE created_at >= '$FAULT_START_TS'::timestamp
    AND created_at < '$FAULT_END_TS'::timestamp
    AND id > 16;
" 2>&1 | tee -a "$RESULTS_DIR/e3_f5_v2_fault.txt"

echo "=== Done ==="

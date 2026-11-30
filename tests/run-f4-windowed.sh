#!/bin/bash
# F4 windowed: RabbitMQ fault injection with time-window tracking
set -uo pipefail

cd "$(dirname "$0")/.."
RESULTS_DIR="resultados"
COMPOSE="docker compose"

echo "=== F4 Windowed Test (RabbitMQ reconnect verification) ==="

# Reset DB
bash tests/reset-db.sh

sleep 2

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
  -e SUMMARY_PATH="$RESULTS_DIR/e3_f4_v2.json" \
  --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
  tests/scenarios/f5-windowed.js &
K6_PID=$!

# Wait until fault window
sleep "$FAULT_START"
STOP_TIME=$(date +%H:%M:%S)
echo "Stopping RabbitMQ at $STOP_TIME"
$COMPOSE stop rabbitmq 2>&1
echo "RabbitMQ stopped at $STOP_TIME" > "$RESULTS_DIR/e3_f4_v2_fault.txt"

# Wait for fault duration
FAULT_DURATION=$((FAULT_END - FAULT_START))
sleep "$FAULT_DURATION"
RESTART_TIME=$(date +%H:%M:%S)
echo "Restarting RabbitMQ at $RESTART_TIME"
$COMPOSE start rabbitmq 2>&1
echo "RabbitMQ restarted at $RESTART_TIME" >> "$RESULTS_DIR/e3_f4_v2_fault.txt"

# Wait for k6 to finish
wait $K6_PID || true
echo "k6 finished at $(date +%H:%M:%S)"

# Wait a few seconds for reconnections and message processing
echo "Waiting 15s for reconnections and message drain..."
sleep 15

# Check queue status
echo ""
echo "=== RabbitMQ queue status ==="
docker exec rabbitmq rabbitmqctl list_queues name messages messages_ready messages_unacknowledged 2>&1 | tee -a "$RESULTS_DIR/e3_f4_v2_fault.txt"

# Check reconnection logs
echo ""
echo "=== Payment-service reconnect logs ==="
docker compose logs payment-service --since 5m 2>&1 | grep -iE "reconnect|connect|channel" | tail -10 | tee -a "$RESULTS_DIR/e3_f4_v2_fault.txt"

echo ""
echo "=== Booking-service reconnect logs ==="
docker compose logs booking-service --since 5m 2>&1 | grep -iE "reconnect|connect|channel" | tail -10 | tee -a "$RESULTS_DIR/e3_f4_v2_fault.txt"

echo ""
echo "=== Notification-service reconnect logs ==="
docker compose logs notification-service --since 5m 2>&1 | grep -iE "reconnect|connect|channel" | tail -10 | tee -a "$RESULTS_DIR/e3_f4_v2_fault.txt"

# Check booking statuses in DB
echo ""
echo "=== Booking status distribution (excluding seeds) ==="
docker exec postgres psql -U hotel_admin -d hotel_reservation -c "
  SELECT status, COUNT(*) as count
  FROM bookings WHERE id > 16
  GROUP BY status ORDER BY status;
" 2>&1 | tee -a "$RESULTS_DIR/e3_f4_v2_fault.txt"

echo ""
echo "=== Done ==="

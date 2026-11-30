#!/bin/bash
# =============================================================================
# Master experiment runner for Hotel Serra Azul distributed system
# Generates evidence for the scientific article
# =============================================================================
set -uo pipefail
# Note: not using -e because k6 exits with code 99 when thresholds are crossed,
# which is expected behavior in many of our experiments.

cd "$(dirname "$0")/.."
RESULTS_DIR="resultados"
RESET_SCRIPT="tests/reset-db.sh"
BASE_URL="${BASE_URL:-http://localhost/api}"
COMPOSE="docker compose"

mkdir -p "$RESULTS_DIR"

log() { echo -e "\n========== $1 ==========\n"; }

reset_db() {
  log "Resetting DB"
  bash "$RESET_SCRIPT"
}

scale_booking() {
  local n=$1
  log "Scaling booking-service to $n replica(s)"
  $COMPOSE up -d --scale booking-service="$n" --no-recreate 2>&1
  sleep 5
  # Wait for replicas to be healthy
  for i in $(seq 1 30); do
    local healthy
    healthy=$($COMPOSE ps booking-service --format json 2>/dev/null | grep -c '"healthy"' || true)
    if [ "$healthy" -ge "$n" ]; then
      echo "All $n booking-service replicas healthy"
      return 0
    fi
    sleep 2
  done
  echo "WARNING: Not all replicas healthy after 60s, continuing anyway"
}

overlap_check() {
  local label=$1
  log "SQL overlap check: $label"
  docker exec postgres psql -U hotel_admin -d hotel_reservation -c "
    SELECT a.id AS booking_a, b.id AS booking_b,
           a.room_number, a.checkin_date, a.checkout_date,
           b.checkin_date AS b_checkin, b.checkout_date AS b_checkout
    FROM bookings a
    JOIN bookings b ON a.room_number = b.room_number
      AND a.id < b.id
      AND a.status NOT IN ('cancelada')
      AND b.status NOT IN ('cancelada')
      AND a.checkin_date < b.checkout_date
      AND b.checkin_date < a.checkout_date
    WHERE a.checkin_date >= '2027-01-01'
    ORDER BY a.room_number, a.checkin_date;
  " 2>&1 | tee "$RESULTS_DIR/${label}_overlap.txt"
}

# =============================================================================
# E1 — Booking Flow (full flow with varying VUs and replicas)
# =============================================================================
run_e1() {
  log "E1 — BOOKING FLOW EXPERIMENTS"

  for replicas in 1 3; do
    scale_booking "$replicas"

    for vus in 50 100 200; do
      for run in 1 2 3; do
        local label="e1_${vus}vu_${replicas}r_run${run}"
        log "E1: $label"

        reset_db
        sleep 2

        k6 run \
          -e BASE_URL="$BASE_URL" \
          -e TARGET_VUS="$vus" \
          -e SUMMARY_PATH="$RESULTS_DIR/${label}.json" \
          --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
          tests/scenarios/booking-flow.js \
          2>&1 | tee "$RESULTS_DIR/${label}.log"

        echo "--- Completed: $label ---"
        sleep 3
      done
    done
  done

  # Return to 1 replica
  scale_booking 1
}

# =============================================================================
# E2 — Concurrent Booking (lock correctness)
# =============================================================================
run_e2() {
  log "E2 — CONCURRENT BOOKING EXPERIMENTS"

  # E2a: 1 replica, lock enabled
  scale_booking 1
  reset_db
  sleep 2
  log "E2a: 1 replica, lock enabled"
  k6 run \
    -e BASE_URL="$BASE_URL" \
    -e SUMMARY_PATH="$RESULTS_DIR/e2a.json" \
    --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
    tests/scenarios/concurrent-booking.js \
    2>&1 | tee "$RESULTS_DIR/e2a.log"
  overlap_check "e2a"

  # E2b: 3 replicas, lock enabled
  scale_booking 3
  reset_db
  sleep 2
  log "E2b: 3 replicas, lock enabled"
  k6 run \
    -e BASE_URL="$BASE_URL" \
    -e SUMMARY_PATH="$RESULTS_DIR/e2b.json" \
    --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
    tests/scenarios/concurrent-booking.js \
    2>&1 | tee "$RESULTS_DIR/e2b.log"
  overlap_check "e2b"

  # E2c: 3 replicas, partial overlap dates
  reset_db
  sleep 2
  log "E2c: 3 replicas, partial overlap"
  k6 run \
    -e BASE_URL="$BASE_URL" \
    -e CHECKIN=2027-06-03 \
    -e CHECKOUT=2027-06-07 \
    -e SUMMARY_PATH="$RESULTS_DIR/e2c.json" \
    --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
    tests/scenarios/concurrent-booking.js \
    2>&1 | tee "$RESULTS_DIR/e2c.log"
  overlap_check "e2c"

  # E2d: 3 replicas, LOCK DISABLED (baseline)
  reset_db
  sleep 2
  log "E2d: 3 replicas, LOCK DISABLED"
  # Temporarily add LOCK_ENABLED=false to .env
  echo "LOCK_ENABLED=false" >> .env
  $COMPOSE stop booking-service 2>&1
  $COMPOSE up -d --scale booking-service=3 2>&1
  sleep 10
  # Wait for healthy
  for i in $(seq 1 30); do
    healthy=$($COMPOSE ps booking-service --format json 2>/dev/null | grep -c '"healthy"' || true)
    [ "$healthy" -ge 3 ] && break
    sleep 2
  done

  k6 run \
    -e BASE_URL="$BASE_URL" \
    -e SUMMARY_PATH="$RESULTS_DIR/e2d.json" \
    --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
    tests/scenarios/concurrent-booking.js \
    2>&1 | tee "$RESULTS_DIR/e2d.log"
  overlap_check "e2d"

  # Restore lock enabled + 1 replica
  # Remove LOCK_ENABLED=false from .env
  sed -i '' '/^LOCK_ENABLED=false$/d' .env
  $COMPOSE stop booking-service 2>&1
  $COMPOSE up -d --scale booking-service=1 2>&1
  sleep 5
}

# =============================================================================
# E3 — Fault Injection
# =============================================================================
run_e3() {
  log "E3 — FAULT INJECTION EXPERIMENTS"
  scale_booking 3
  reset_db
  sleep 2

  # F1: Kill one booking-service replica during load
  log "E3-F1: Kill booking replica during load"
  reset_db && sleep 2
  k6 run -e BASE_URL="$BASE_URL" -e TARGET_VUS=50 \
    -e SUMMARY_PATH="$RESULTS_DIR/e3_f1.json" \
    --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
    tests/scenarios/booking-flow.js &
  K6_PID=$!
  sleep 40  # Wait past warmup
  REPLICA=$(docker ps --filter "name=booking-service" -q | head -1)
  echo "Killing replica: $REPLICA at $(date +%H:%M:%S)"
  docker kill "$REPLICA" 2>&1
  echo "Replica killed at $(date +%H:%M:%S)" | tee "$RESULTS_DIR/e3_f1_fault.txt"
  wait $K6_PID || true
  cp "$RESULTS_DIR/e3_f1.json" "$RESULTS_DIR/e3_f1.json" 2>/dev/null || true
  # Restore
  $COMPOSE up -d --scale booking-service=3 --no-recreate 2>&1
  sleep 10

  # F2: Stop payment-service during load
  log "E3-F2: Stop payment-service"
  reset_db && sleep 2
  k6 run -e BASE_URL="$BASE_URL" -e TARGET_VUS=50 \
    -e SUMMARY_PATH="$RESULTS_DIR/e3_f2.json" \
    --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
    tests/scenarios/booking-flow.js &
  K6_PID=$!
  sleep 40
  echo "Stopping payment-service at $(date +%H:%M:%S)" | tee "$RESULTS_DIR/e3_f2_fault.txt"
  $COMPOSE stop payment-service 2>&1
  sleep 60
  echo "Restarting payment-service at $(date +%H:%M:%S)" | tee -a "$RESULTS_DIR/e3_f2_fault.txt"
  $COMPOSE start payment-service 2>&1
  wait $K6_PID || true
  sleep 5

  # F3: Stop notification-service 60s
  log "E3-F3: Stop notification-service 60s"
  reset_db && sleep 2
  k6 run -e BASE_URL="$BASE_URL" -e TARGET_VUS=50 \
    -e SUMMARY_PATH="$RESULTS_DIR/e3_f3.json" \
    --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
    tests/scenarios/booking-flow.js &
  K6_PID=$!
  sleep 40
  echo "Stopping notification-service at $(date +%H:%M:%S)" | tee "$RESULTS_DIR/e3_f3_fault.txt"
  $COMPOSE stop notification-service 2>&1
  sleep 60
  echo "Restarting notification-service at $(date +%H:%M:%S)" | tee -a "$RESULTS_DIR/e3_f3_fault.txt"
  $COMPOSE start notification-service 2>&1
  wait $K6_PID || true
  # Check unprocessed messages
  docker exec rabbitmq rabbitmqctl list_queues name messages 2>&1 | tee "$RESULTS_DIR/e3_f3_queues.txt"
  sleep 5

  # F4: Stop RabbitMQ 60s
  log "E3-F4: Stop RabbitMQ 60s"
  reset_db && sleep 2
  k6 run -e BASE_URL="$BASE_URL" -e TARGET_VUS=50 \
    -e SUMMARY_PATH="$RESULTS_DIR/e3_f4.json" \
    --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
    tests/scenarios/booking-flow.js &
  K6_PID=$!
  sleep 40
  echo "Stopping rabbitmq at $(date +%H:%M:%S)" | tee "$RESULTS_DIR/e3_f4_fault.txt"
  $COMPOSE stop rabbitmq 2>&1
  sleep 60
  echo "Restarting rabbitmq at $(date +%H:%M:%S)" | tee -a "$RESULTS_DIR/e3_f4_fault.txt"
  $COMPOSE start rabbitmq 2>&1
  wait $K6_PID || true
  sleep 10
  docker exec rabbitmq rabbitmqctl list_queues name messages 2>&1 | tee "$RESULTS_DIR/e3_f4_queues.txt"
  sleep 5

  # F5: Stop Redis 60s
  log "E3-F5: Stop Redis 60s"
  reset_db && sleep 2
  k6 run -e BASE_URL="$BASE_URL" -e TARGET_VUS=50 \
    -e SUMMARY_PATH="$RESULTS_DIR/e3_f5.json" \
    --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
    tests/scenarios/booking-flow.js &
  K6_PID=$!
  sleep 40
  echo "Stopping redis at $(date +%H:%M:%S)" | tee "$RESULTS_DIR/e3_f5_fault.txt"
  $COMPOSE stop redis 2>&1
  sleep 60
  echo "Restarting redis at $(date +%H:%M:%S)" | tee -a "$RESULTS_DIR/e3_f5_fault.txt"
  $COMPOSE start redis 2>&1
  wait $K6_PID || true
  sleep 5

  # Restore everything
  scale_booking 1
}

# =============================================================================
# MAIN
# =============================================================================
case "${1:-all}" in
  e1)  run_e1 ;;
  e2)  run_e2 ;;
  e3)  run_e3 ;;
  all)
    run_e1
    run_e2
    run_e3
    ;;
  *)
    echo "Usage: $0 {e1|e2|e3|all}"
    exit 1
    ;;
esac

log "ALL EXPERIMENTS COMPLETE"
echo "Results in: $RESULTS_DIR/"
ls -la "$RESULTS_DIR/"

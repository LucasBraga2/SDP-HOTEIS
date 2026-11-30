import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter, Trend } from 'k6/metrics';

/**
 * F5-windowed — Redis fault injection with windowed metrics
 *
 * Three windows:
 *   BEFORE : 0s–40s   (warmup 30s + 10s stable)
 *   DURING : 40s–100s  (Redis stopped externally at ~40s, restored at ~100s)
 *   AFTER  : 100s–210s (recovery + steady state)
 *
 * Env REDIS_STOP and REDIS_START override window boundaries (epoch seconds).
 * If not set, uses wall-clock heuristics from the test start.
 */

const BASE_URL = __ENV.BASE_URL || 'http://localhost/api';

// We'll tag every request with a "window" tag
const bookings_201_before  = new Counter('bookings_201_before');
const bookings_201_during  = new Counter('bookings_201_during');
const bookings_201_after   = new Counter('bookings_201_after');

const bookings_409_before  = new Counter('bookings_409_before');
const bookings_409_during  = new Counter('bookings_409_during');
const bookings_409_after   = new Counter('bookings_409_after');

const bookings_503_before  = new Counter('bookings_503_before');
const bookings_503_during  = new Counter('bookings_503_during');
const bookings_503_after   = new Counter('bookings_503_after');

const bookings_other_before = new Counter('bookings_other_before');
const bookings_other_during = new Counter('bookings_other_during');
const bookings_other_after  = new Counter('bookings_other_after');

const payments_ok_before   = new Counter('payments_ok_before');
const payments_ok_during   = new Counter('payments_ok_during');
const payments_ok_after    = new Counter('payments_ok_after');

const payments_fail_before  = new Counter('payments_fail_before');
const payments_fail_during  = new Counter('payments_fail_during');
const payments_fail_after   = new Counter('payments_fail_after');

const latency_before = new Trend('latency_before');
const latency_during = new Trend('latency_during');
const latency_after  = new Trend('latency_after');

// Window boundaries — set via env or computed from test start
const TEST_START = parseInt(__ENV.TEST_START || '0');
const FAULT_START = parseInt(__ENV.FAULT_START || '40');  // seconds from test start
const FAULT_END   = parseInt(__ENV.FAULT_END   || '100'); // seconds from test start

export const options = {
  stages: [
    { duration: '30s', target: 50 },   // warmup ramp
    { duration: '3m',  target: 50 },   // measurement
  ],
};

const ROOM_TYPES = ['std', 'sup', 'fam', 'mst'];

function futureDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().split('T')[0];
}

function getWindow() {
  // Use elapsed time since the scenario started
  const elapsed = (__VU > 0) ? (Date.now() / 1000 - TEST_START) : 0;
  if (elapsed < FAULT_START) return 'before';
  if (elapsed < FAULT_END) return 'during';
  return 'after';
}

export default function () {
  const w = getWindow();
  const offset = Math.floor(Math.random() * 150) + 30;
  const checkin  = futureDate(offset);
  const checkout = futureDate(offset + Math.floor(Math.random() * 4) + 1);
  const guests = Math.floor(Math.random() * 3) + 1;

  // 1. Availability
  const availRes = http.get(
    `${BASE_URL}/bookings/availability?checkin=${checkin}&checkout=${checkout}&guests=${guests}`
  );

  if (availRes.status !== 200) {
    // Count as other error for the booking step
    if (w === 'before') bookings_other_before.add(1);
    else if (w === 'during') bookings_other_during.add(1);
    else bookings_other_after.add(1);

    sleep(0.3);
    return;
  }

  sleep(0.1);

  // 2. Create booking
  const roomType = ROOM_TYPES[Math.floor(Math.random() * ROOM_TYPES.length)];
  const t0 = Date.now();

  const bookingRes = http.post(
    `${BASE_URL}/bookings`,
    JSON.stringify({
      room_type_id: roomType,
      guest_name: `F5 VU ${__VU}-${__ITER}`,
      guest_email: `f5_${__VU}_${__ITER}@loadtest.com`,
      checkin_date: checkin,
      checkout_date: checkout,
      adults: guests,
      children: 0,
    }),
    { headers: { 'Content-Type': 'application/json' } }
  );

  const dur = Date.now() - t0;
  if (w === 'before') latency_before.add(dur);
  else if (w === 'during') latency_during.add(dur);
  else latency_after.add(dur);

  if (bookingRes.status === 201) {
    if (w === 'before') bookings_201_before.add(1);
    else if (w === 'during') bookings_201_during.add(1);
    else bookings_201_after.add(1);

    // 3. Pay
    const booking = JSON.parse(bookingRes.body);
    sleep(0.1);

    const payRes = http.post(
      `${BASE_URL}/payments`,
      JSON.stringify({
        booking_id: booking.id,
        method: Math.random() > 0.5 ? 'card' : 'pix',
        amount: 320 * (Math.floor(Math.random() * 4) + 1),
      }),
      { headers: { 'Content-Type': 'application/json' } }
    );

    if (payRes.status === 200) {
      if (w === 'before') payments_ok_before.add(1);
      else if (w === 'during') payments_ok_during.add(1);
      else payments_ok_after.add(1);
    } else {
      if (w === 'before') payments_fail_before.add(1);
      else if (w === 'during') payments_fail_during.add(1);
      else payments_fail_after.add(1);
    }
  } else if (bookingRes.status === 409) {
    if (w === 'before') bookings_409_before.add(1);
    else if (w === 'during') bookings_409_during.add(1);
    else bookings_409_after.add(1);
  } else if (bookingRes.status === 503) {
    if (w === 'before') bookings_503_before.add(1);
    else if (w === 'during') bookings_503_during.add(1);
    else bookings_503_after.add(1);
  } else {
    if (w === 'before') bookings_other_before.add(1);
    else if (w === 'during') bookings_other_during.add(1);
    else bookings_other_after.add(1);
  }

  sleep(0.3 + Math.random() * 0.5);
}

export function handleSummary(data) {
  const m = data.metrics;
  const c = (name) => m[name]?.values?.count || 0;
  const stat = (name, s) => {
    const v = m[name]?.values?.[s];
    return v !== undefined ? v.toFixed(2) : 'N/A';
  };

  const lines = [
    '=== F5 Windowed Results ===',
    '',
    'Window      | 201  | 409  | 503  | Other | Pay OK | Pay Fail | Latency avg(ms) | p95(ms)',
    '------------|------|------|------|-------|--------|----------|-----------------|--------',
    `BEFORE      | ${String(c('bookings_201_before')).padStart(4)} | ${String(c('bookings_409_before')).padStart(4)} | ${String(c('bookings_503_before')).padStart(4)} | ${String(c('bookings_other_before')).padStart(5)} | ${String(c('payments_ok_before')).padStart(6)} | ${String(c('payments_fail_before')).padStart(8)} | ${stat('latency_before','avg').padStart(15)} | ${stat('latency_before','p(95)')}`,
    `DURING      | ${String(c('bookings_201_during')).padStart(4)} | ${String(c('bookings_409_during')).padStart(4)} | ${String(c('bookings_503_during')).padStart(4)} | ${String(c('bookings_other_during')).padStart(5)} | ${String(c('payments_ok_during')).padStart(6)} | ${String(c('payments_fail_during')).padStart(8)} | ${stat('latency_during','avg').padStart(15)} | ${stat('latency_during','p(95)')}`,
    `AFTER       | ${String(c('bookings_201_after')).padStart(4)} | ${String(c('bookings_409_after')).padStart(4)} | ${String(c('bookings_503_after')).padStart(4)} | ${String(c('bookings_other_after')).padStart(5)} | ${String(c('payments_ok_after')).padStart(6)} | ${String(c('payments_fail_after')).padStart(8)} | ${stat('latency_after','avg').padStart(15)} | ${stat('latency_after','p(95)')}`,
    '',
    `Fault window: ${FAULT_START}s – ${FAULT_END}s from test start`,
    '===========================',
  ];

  const result = { stdout: lines.join('\n') + '\n' };

  const exportPath = __ENV.SUMMARY_PATH;
  if (exportPath) {
    result[exportPath] = JSON.stringify(data, null, 2);
  }

  return result;
}

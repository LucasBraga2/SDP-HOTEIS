import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

/**
 * E2 — concurrent-booking.js
 *
 * 100 VUs, 1 iteration each, all booking the SAME room (Suíte Master 203)
 * for the SAME dates. Tests distributed lock correctness.
 *
 * Usage:
 *   k6 run -e BASE_URL=http://localhost/api \
 *     --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
 *     --summary-export=resultados/e2a.json \
 *     tests/scenarios/concurrent-booking.js
 *
 * Variants controlled via env vars:
 *   CHECKIN / CHECKOUT — override dates (for partial overlap test E2c)
 *   ROOM_TYPE — override room type (default: mst, only 1 room)
 */

const BASE_URL  = __ENV.BASE_URL  || 'http://localhost/api';
const ROOM_TYPE = __ENV.ROOM_TYPE || 'mst';
const CHECKIN   = __ENV.CHECKIN   || '2027-06-01';
const CHECKOUT  = __ENV.CHECKOUT  || '2027-06-05';

// Custom counters matching the spec names
const reservas_201   = new Counter('reservas_201');
const reservas_409   = new Counter('reservas_409');
const reservas_other = new Counter('reservas_other');

export const options = {
  scenarios: {
    concurrent_same_room: {
      executor: 'shared-iterations',
      vus: 100,
      iterations: 100,
      maxDuration: '60s',
    },
  },
  // No thresholds — we analyze results after the run
};

export default function () {
  const vuId = __VU;

  const res = http.post(
    `${BASE_URL}/bookings`,
    JSON.stringify({
      room_type_id: ROOM_TYPE,
      guest_name: `Concurrent VU ${vuId}`,
      guest_email: `conc_${vuId}@loadtest.com`,
      checkin_date: CHECKIN,
      checkout_date: CHECKOUT,
      adults: 2,
      children: 0,
    }),
    { headers: { 'Content-Type': 'application/json' } }
  );

  if (res.status === 201) {
    reservas_201.add(1);

    // Pay for the booking so it becomes confirmed
    const booking = JSON.parse(res.body);
    http.post(
      `${BASE_URL}/payments`,
      JSON.stringify({
        booking_id: booking.id,
        method: 'pix',
        amount: 780 * 4,
      }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  } else if (res.status === 409) {
    reservas_409.add(1);
  } else {
    reservas_other.add(1);
  }

  check(res, {
    'response is 201 or 409': (r) => r.status === 201 || r.status === 409,
  });
}

export function handleSummary(data) {
  const m = data.metrics;
  const c201  = m.reservas_201?.values?.count   || 0;
  const c409  = m.reservas_409?.values?.count   || 0;
  const other = m.reservas_other?.values?.count  || 0;
  const total = c201 + c409 + other;

  const lines = [
    '=== E2 Concurrent Booking Results ===',
    `Total attempts:    ${total}`,
    `reservas_201:      ${c201}`,
    `reservas_409:      ${c409}`,
    `reservas_other:    ${other}`,
    `Lock effective:    ${c201 <= 1 ? 'YES' : 'NO — POSSIBLE DOUBLE BOOKING'}`,
    `Double bookings:   ${c201 > 1 ? 'WARNING: ' + c201 + ' succeeded!' : 'NONE'}`,
    `Room type:         ${ROOM_TYPE}`,
    `Dates:             ${CHECKIN} → ${CHECKOUT}`,
    '=====================================',
  ];

  const result = { stdout: lines.join('\n') + '\n' };

  // JSON export
  const exportPath = __ENV.SUMMARY_PATH;
  if (exportPath) {
    result[exportPath] = JSON.stringify(data, null, 2);
  }

  return result;
}

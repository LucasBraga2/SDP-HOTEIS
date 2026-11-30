import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Rate, Trend, Counter } from 'k6/metrics';

/**
 * E1 — booking-flow.js
 *
 * Full booking flow: availability → create booking → payment → verify status.
 *
 * Usage (example for 100 VUs):
 *   k6 run --vus 100 --duration 3m30s \
 *     --summary-trend-stats="avg,min,med,max,p(95),p(99)" \
 *     --summary-export=resultados/e1_100vu_1r_run1.json \
 *     -e BASE_URL=http://localhost/api \
 *     tests/scenarios/booking-flow.js
 *
 * The first 30s are warmup (ramping). Measurement is the remaining 3min.
 */

const BASE_URL = __ENV.BASE_URL || 'http://localhost/api';

// Custom metrics
const bookingSuccess = new Rate('booking_success_rate');
const flowDuration   = new Trend('flow_duration_ms');
const reservas_201   = new Counter('reservas_201');
const reservas_409   = new Counter('reservas_409');
const reservas_other = new Counter('reservas_other');
const payments_ok    = new Counter('payments_ok');
const payments_fail  = new Counter('payments_fail');

// Options are overridden via CLI (--vus, --duration) for E1 experiments.
// Default gives a quick sanity check.
export const options = {
  stages: [
    { duration: '30s', target: __ENV.TARGET_VUS ? parseInt(__ENV.TARGET_VUS) : 50 },   // warmup ramp
    { duration: '3m',  target: __ENV.TARGET_VUS ? parseInt(__ENV.TARGET_VUS) : 50 },   // measurement
  ],
  thresholds: {
    http_req_duration: ['p(95)<5000'],
    booking_success_rate: ['rate>0.5'],
  },
};

const ROOM_TYPES = ['std', 'sup', 'fam', 'mst'];

function futureDate(daysFromNow) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().split('T')[0];
}

export default function () {
  const vuId = __VU;
  const iter  = __ITER;
  const t0 = Date.now();

  let success = false;

  group('01_availability', function () {
    // Random dates 30-180 days in the future to avoid collisions with seeds
    const offset = Math.floor(Math.random() * 150) + 30;
    const checkin  = futureDate(offset);
    const checkout = futureDate(offset + Math.floor(Math.random() * 4) + 1);
    const guests = Math.floor(Math.random() * 3) + 1;

    const availRes = http.get(
      `${BASE_URL}/bookings/availability?checkin=${checkin}&checkout=${checkout}&guests=${guests}`,
      { tags: { name: 'availability' } }
    );

    const availOk = check(availRes, {
      'avail 200': (r) => r.status === 200,
    });

    if (!availOk) {
      bookingSuccess.add(false);
      return;
    }

    sleep(0.1 + Math.random() * 0.3);

    // 2. Create booking
    const roomType = ROOM_TYPES[Math.floor(Math.random() * ROOM_TYPES.length)];

    const bookingRes = http.post(
      `${BASE_URL}/bookings`,
      JSON.stringify({
        room_type_id: roomType,
        guest_name: `K6 User ${vuId}-${iter}`,
        guest_email: `k6_${vuId}_${iter}@loadtest.com`,
        checkin_date: checkin,
        checkout_date: checkout,
        adults: guests,
        children: 0,
      }),
      { headers: { 'Content-Type': 'application/json' }, tags: { name: 'create_booking' } }
    );

    if (bookingRes.status === 201) {
      reservas_201.add(1);
    } else if (bookingRes.status === 409) {
      reservas_409.add(1);
      bookingSuccess.add(false);
      return;
    } else {
      reservas_other.add(1);
      bookingSuccess.add(false);
      return;
    }

    check(bookingRes, {
      'booking 201': (r) => r.status === 201,
      'has code': (r) => {
        try { return JSON.parse(r.body).code.startsWith('SA-'); } catch { return false; }
      },
    });

    const booking = JSON.parse(bookingRes.body);
    sleep(0.1 + Math.random() * 0.2);

    // 3. Payment
    const payRes = http.post(
      `${BASE_URL}/payments`,
      JSON.stringify({
        booking_id: booking.id,
        method: Math.random() > 0.5 ? 'card' : 'pix',
        amount: 320 * (Math.floor(Math.random() * 4) + 1),
      }),
      { headers: { 'Content-Type': 'application/json' }, tags: { name: 'payment' } }
    );

    if (check(payRes, { 'payment 200': (r) => r.status === 200 })) {
      payments_ok.add(1);
    } else {
      payments_fail.add(1);
      bookingSuccess.add(false);
      return;
    }

    sleep(0.5);

    // 4. Verify booking (should be confirmada after notification processes)
    const verifyRes = http.get(`${BASE_URL}/bookings/${booking.id}`, {
      tags: { name: 'verify_booking' },
    });

    check(verifyRes, {
      'verify 200': (r) => r.status === 200,
    });

    success = true;
    bookingSuccess.add(true);
  });

  flowDuration.add(Date.now() - t0);
  sleep(0.5 + Math.random());
}

export function handleSummary(data) {
  // Build text summary
  const lines = [];
  lines.push('=== E1 Booking Flow Summary ===');

  const metrics = data.metrics;
  const fmt = (m, stat) => {
    const v = metrics[m]?.values?.[stat];
    return v !== undefined ? v.toFixed(2) : 'N/A';
  };

  lines.push(`http_req_duration  avg=${fmt('http_req_duration','avg')}ms  med=${fmt('http_req_duration','med')}ms  p95=${fmt('http_req_duration','p(95)')}ms  p99=${fmt('http_req_duration','p(99)')}ms`);
  lines.push(`http_reqs          count=${metrics.http_reqs?.values?.count || 0}  rate=${fmt('http_reqs','rate')}/s`);
  lines.push(`reservas_201       ${metrics.reservas_201?.values?.count || 0}`);
  lines.push(`reservas_409       ${metrics.reservas_409?.values?.count || 0}`);
  lines.push(`reservas_other     ${metrics.reservas_other?.values?.count || 0}`);
  lines.push(`payments_ok        ${metrics.payments_ok?.values?.count || 0}`);
  lines.push(`payments_fail      ${metrics.payments_fail?.values?.count || 0}`);
  lines.push(`booking_success    ${fmt('booking_success_rate','rate')}`);
  lines.push(`flow_duration_ms   avg=${fmt('flow_duration_ms','avg')}  p95=${fmt('flow_duration_ms','p(95)')}`);
  lines.push('===============================');

  const result = { stdout: lines.join('\n') + '\n' };

  // If --summary-export is set, k6 handles the JSON export automatically.
  // We also write our custom text summary.
  const exportPath = __ENV.SUMMARY_PATH;
  if (exportPath) {
    result[exportPath] = JSON.stringify(data, null, 2);
  }

  return result;
}

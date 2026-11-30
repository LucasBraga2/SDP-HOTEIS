#!/bin/bash
# Reset database to seed state - drops and recreates all test data
set -e
CONTAINER=${1:-postgres}
DB_USER=${DB_USER:-hotel_admin}
DB_NAME=${DB_NAME:-hotel_reservation}
docker exec "$CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -c "
  TRUNCATE payments, notifications, bookings RESTART IDENTITY CASCADE;
  -- Re-insert seed bookings
  INSERT INTO bookings (code, room_number, guest_name, guest_email, checkin_date, checkout_date, adults, children, status) VALUES
    ('SA-10001', '101', 'Ana Souza', 'ana@email.com', '2026-12-01', '2026-12-04', 2, 0, 'checkin'),
    ('SA-10002', '101', 'Carlos Lima', 'carlos@email.com', '2026-12-06', '2026-12-10', 2, 0, 'confirmada'),
    ('SA-10003', '102', 'Marina Alves', 'marina@email.com', '2026-12-03', '2026-12-05', 1, 0, 'confirmada'),
    ('SA-10004', '102', 'Pedro Rocha', 'pedro@email.com', '2026-12-10', '2026-12-14', 2, 0, 'pendente'),
    ('SA-10005', '103', 'Juliana Castro', 'juliana@email.com', '2026-12-02', '2026-12-07', 2, 0, 'confirmada'),
    ('SA-10006', '103', 'Thiago Mendes', 'thiago@email.com', '2026-12-09', '2026-12-14', 2, 0, 'confirmada'),
    ('SA-10007', '104', 'Rafael Dias', 'rafael@email.com', '2026-12-07', '2026-12-10', 1, 0, 'confirmada'),
    ('SA-10008', '104', 'Sofia Ramos', 'sofia@email.com', '2026-12-11', '2026-12-16', 2, 0, 'pendente'),
    ('SA-10009', '201', 'Família Oliveira', 'oliveira@email.com', '2026-12-04', '2026-12-09', 2, 2, 'confirmada'),
    ('SA-10010', '201', 'Beatriz Nunes', 'beatriz@email.com', '2026-12-11', '2026-12-15', 2, 1, 'pendente'),
    ('SA-10011', '202', 'Lucas Martins', 'lucas@email.com', '2026-12-01', '2026-12-03', 2, 2, 'checkin'),
    ('SA-10012', '202', 'Fernanda Reis', 'fernanda@email.com', '2026-12-14', '2026-12-18', 2, 1, 'confirmada'),
    ('SA-10013', '203', 'Roberto Gomes', 'roberto@email.com', '2026-12-05', '2026-12-08', 2, 1, 'confirmada'),
    ('SA-10014', '204', 'Camila Prado', 'camila@email.com', '2026-12-09', '2026-12-13', 2, 0, 'confirmada'),
    ('SA-10015', '203', 'Helena Duarte', 'helena@email.com', '2026-12-16', '2026-12-19', 2, 0, 'confirmada'),
    ('SA-10016', '101', 'Igor Teixeira', 'igor@email.com', '2026-12-17', '2026-12-19', 1, 0, 'pendente');
  INSERT INTO payments (booking_id, method, amount, status) VALUES
    (1, 'card', 960.00, 'confirmed'), (2, 'pix', 1680.00, 'confirmed'),
    (3, 'card', 640.00, 'confirmed'), (5, 'pix', 2100.00, 'confirmed'),
    (6, 'card', 2100.00, 'confirmed'), (7, 'pix', 1260.00, 'confirmed'),
    (9, 'card', 2800.00, 'confirmed'), (11, 'card', 1120.00, 'confirmed'),
    (12, 'pix', 2240.00, 'confirmed'), (13, 'card', 2340.00, 'confirmed'),
    (14, 'pix', 1680.00, 'confirmed'), (15, 'card', 2340.00, 'confirmed');
" 2>&1
# Flush Redis availability cache
docker exec redis redis-cli FLUSHDB 2>/dev/null || true
echo "DB reset OK"

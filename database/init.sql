-- ============================================
-- Hotel Reservation System - Database Schema
-- ============================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Room types
CREATE TABLE room_types (
    id VARCHAR(10) PRIMARY KEY,
    name VARCHAR(50) NOT NULL,
    capacity INT NOT NULL,
    price_per_night DECIMAL(10,2) NOT NULL,
    description TEXT,
    amenities TEXT[] DEFAULT '{}'
);

-- Rooms
CREATE TABLE rooms (
    number VARCHAR(10) PRIMARY KEY,
    type_id VARCHAR(10) NOT NULL REFERENCES room_types(id),
    floor INT NOT NULL,
    active BOOLEAN DEFAULT true
);

-- Users (admin + guests)
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255),
    role VARCHAR(20) NOT NULL DEFAULT 'guest',
    active BOOLEAN DEFAULT true,
    last_login TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

-- Bookings
CREATE TABLE bookings (
    id SERIAL PRIMARY KEY,
    code VARCHAR(20) UNIQUE NOT NULL,
    room_number VARCHAR(10) NOT NULL REFERENCES rooms(number),
    guest_id INT REFERENCES users(id),
    guest_name VARCHAR(100) NOT NULL,
    guest_email VARCHAR(100),
    checkin_date DATE NOT NULL,
    checkout_date DATE NOT NULL,
    adults INT NOT NULL DEFAULT 1,
    children INT NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'pendente',
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW(),
    CONSTRAINT valid_dates CHECK (checkout_date > checkin_date),
    CONSTRAINT valid_guests CHECK (adults >= 1)
);

-- Payments
CREATE TABLE payments (
    id SERIAL PRIMARY KEY,
    booking_id INT NOT NULL REFERENCES bookings(id),
    method VARCHAR(20) NOT NULL,
    amount DECIMAL(10,2) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- Notifications log
CREATE TABLE notifications (
    id SERIAL PRIMARY KEY,
    booking_id INT REFERENCES bookings(id),
    event_type VARCHAR(50) NOT NULL,
    payload JSONB,
    processed_at TIMESTAMP DEFAULT NOW()
);

-- Indexes for performance
CREATE INDEX idx_bookings_room_dates ON bookings (room_number, checkin_date, checkout_date)
    WHERE status NOT IN ('cancelada', 'checkout');
CREATE INDEX idx_bookings_status ON bookings (status);
CREATE INDEX idx_bookings_code ON bookings (code);
CREATE INDEX idx_payments_booking ON payments (booking_id);
CREATE INDEX idx_users_email ON users (email);
CREATE INDEX idx_users_role ON users (role);

-- ============================================
-- Seed Data (matches prototype)
-- ============================================

-- Room types
INSERT INTO room_types (id, name, capacity, price_per_night, description, amenities) VALUES
    ('std', 'Standard', 2, 320.00, 'Cama de casal, vista para o jardim, 22 m²', ARRAY['Wi‑Fi', 'Ar-condicionado', 'Café da manhã']),
    ('sup', 'Superior', 2, 420.00, 'Cama queen, varanda com vista para a serra, 28 m²', ARRAY['Wi‑Fi', 'Varanda', 'Frigobar', 'Café da manhã']),
    ('fam', 'Família', 4, 560.00, 'Casal + 2 solteiros, sala integrada, 38 m²', ARRAY['Wi‑Fi', 'Sofá-cama', 'Frigobar', 'Café da manhã']),
    ('mst', 'Suíte Master', 3, 780.00, 'Cama king, lareira e banheira, 45 m²', ARRAY['Wi‑Fi', 'Lareira', 'Banheira', 'Café da manhã']);

-- Rooms
INSERT INTO rooms (number, type_id, floor, active) VALUES
    ('101', 'std', 1, true), ('102', 'std', 1, true),
    ('103', 'sup', 1, true), ('104', 'sup', 1, true),
    ('201', 'fam', 2, true), ('202', 'fam', 2, true),
    ('203', 'mst', 2, true), ('204', 'sup', 2, true);

-- Admin users (password: admin123 - bcrypt hash)
INSERT INTO users (name, email, password_hash, role, active, last_login) VALUES
    ('Mariana Costa', 'admin@serraazul.com.br', crypt('admin123', gen_salt('bf')), 'admin', true, NOW()),
    ('João Pereira', 'joao@serraazul.com.br', crypt('admin123', gen_salt('bf')), 'recepcao', true, NOW()),
    ('Ana Lúcia Prado', 'ana.lucia@serraazul.com.br', crypt('admin123', gen_salt('bf')), 'governanca', true, NOW()),
    ('Paulo Silva', 'paulo@serraazul.com.br', crypt('admin123', gen_salt('bf')), 'recepcao', false, '2026-11-12');

-- Sample bookings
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

-- Sample payments for confirmed bookings
INSERT INTO payments (booking_id, method, amount, status) VALUES
    (1, 'card', 960.00, 'confirmed'),
    (2, 'pix', 1680.00, 'confirmed'),
    (3, 'card', 640.00, 'confirmed'),
    (5, 'pix', 2100.00, 'confirmed'),
    (6, 'card', 2100.00, 'confirmed'),
    (7, 'pix', 1260.00, 'confirmed'),
    (9, 'card', 2800.00, 'confirmed'),
    (11, 'card', 1120.00, 'confirmed'),
    (12, 'pix', 2240.00, 'confirmed'),
    (13, 'card', 2340.00, 'confirmed'),
    (14, 'pix', 1680.00, 'confirmed'),
    (15, 'card', 2340.00, 'confirmed');

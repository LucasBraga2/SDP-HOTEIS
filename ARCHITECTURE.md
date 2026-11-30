# Sistema Distribuído de Reserva de Hotéis - Arquitetura

## Visão Geral

Sistema de gerenciamento de hotéis com reservas, pagamentos e disponibilidade em tempo real, construído com arquitetura de microsserviços orquestrados via Docker Compose.

**Hotel:** Pousada Serra Azul (baseado no protótipo)

---

## Arquitetura Mermaid

```mermaid
graph TB
    subgraph Cliente
        FE["Frontend React (Vite)<br/>:3000"]
    end

    subgraph Infraestrutura
        NGINX["NGINX<br/>Load Balancer / Reverse Proxy<br/>:80"]
        RMQ["RabbitMQ<br/>Message Broker<br/>:5672 / :15672"]
        PG["PostgreSQL<br/>Banco Principal<br/>:5432"]
        RD["Redis<br/>Cache / Sessões<br/>:6379"]
    end

    subgraph Microsserviços
        GW["API Gateway<br/>Express/TS :4000"]
        AUTH["Auth Service<br/>Express/TS :4001"]
        HOTEL["Hotel Service<br/>Express/TS :4002"]
        BOOK["Booking Service<br/>Express/TS :4003"]
        PAY["Payment Service<br/>Express/TS :4004"]
        NOTIF["Notification Service<br/>Express/TS :4005"]
    end

    subgraph Monitoramento
        PROM["Prometheus<br/>Métricas :9090"]
        GRAF["Grafana<br/>Dashboards :3001"]
    end

    FE -->|HTTP| NGINX
    NGINX -->|proxy_pass| GW
    NGINX -->|proxy_pass| FE

    GW -->|REST| AUTH
    GW -->|REST| HOTEL
    GW -->|REST| BOOK
    GW -->|REST| PAY

    AUTH -->|read/write| PG
    AUTH -->|sessions| RD
    HOTEL -->|read/write| PG
    HOTEL -->|cache| RD
    BOOK -->|read/write| PG
    BOOK -->|cache / locks| RD
    BOOK -->|publish| RMQ
    PAY -->|read/write| PG
    PAY -->|publish| RMQ

    RMQ -->|consume| NOTIF
    NOTIF -->|read| PG

    PROM -->|scrape| GW
    PROM -->|scrape| AUTH
    PROM -->|scrape| HOTEL
    PROM -->|scrape| BOOK
    PROM -->|scrape| PAY
    PROM -->|scrape| NOTIF
    GRAF -->|query| PROM

    style NGINX fill:#2d8cf0,color:#fff
    style GW fill:#722ed1,color:#fff
    style AUTH fill:#fa8c16,color:#fff
    style HOTEL fill:#52c41a,color:#fff
    style BOOK fill:#1890ff,color:#fff
    style PAY fill:#eb2f96,color:#fff
    style NOTIF fill:#13c2c2,color:#fff
    style RMQ fill:#ff6600,color:#fff
    style PG fill:#336791,color:#fff
    style RD fill:#d92b2b,color:#fff
    style PROM fill:#e6522c,color:#fff
    style GRAF fill:#f9a825,color:#000
    style FE fill:#61dafb,color:#000
```

### Fluxo de Comunicação

```mermaid
sequenceDiagram
    participant U as Usuário
    participant FE as Frontend
    participant NG as NGINX
    participant GW as API Gateway
    participant BK as Booking Service
    participant PY as Payment Service
    participant RQ as RabbitMQ
    participant NF as Notification Service
    participant DB as PostgreSQL
    participant RD as Redis

    U->>FE: Busca quartos disponíveis
    FE->>NG: GET /api/hotels/rooms/available
    NG->>GW: proxy_pass
    GW->>BK: GET /rooms/available?checkin&checkout&guests
    BK->>RD: Check cache
    RD-->>BK: miss
    BK->>DB: SELECT quartos disponíveis
    DB-->>BK: lista de quartos
    BK->>RD: SET cache (TTL 30s)
    BK-->>GW: 200 quartos[]
    GW-->>FE: resposta

    U->>FE: Confirma reserva + pagamento
    FE->>NG: POST /api/bookings
    NG->>GW: proxy_pass
    GW->>BK: POST /bookings
    BK->>RD: SET lock:room:{num} uuid NX EX 10
    RD-->>BK: OK (lock adquirido)
    BK->>DB: SELECT overlap check (quarto + datas)
    DB-->>BK: sem conflito
    BK->>DB: INSERT reserva (status: pendente)
    BK->>RD: EVAL Lua unlock (verifica UUID)
    BK->>RQ: publish booking.created
    BK-->>GW: 201 reserva criada (pendente)

    GW->>PY: POST /payments
    PY->>DB: INSERT pagamento (status: pending)
    Note over PY: Simula processamento
    PY->>DB: UPDATE pagamento (status: confirmed)
    PY->>RQ: publish payment.confirmed
    PY-->>GW: 200 pagamento ok

    RQ->>NF: consume payment.confirmed
    NF->>DB: UPDATE reserva (status: confirmada)
    NF->>NF: Envia email confirmação (log)
    Note over GW,FE: Frontend poll/retorna confirmação
```

---

## Requisitos do Trabalho vs. Nossa Solução

| Requisito | Como Atendemos | Detalhes |
|---|---|---|
| **Múltiplos contêineres** | 13 containers | Frontend, NGINX, API Gateway, Auth, Hotel, Booking, Payment, Notification, PostgreSQL, Redis, RabbitMQ, RabbitMQ Management, Prometheus, Grafana |
| **Comunicação entre serviços** | REST + Mensageria | Síncrono via REST (serviço a serviço) + Assíncrono via RabbitMQ (eventos) |
| **Persistência de dados** | PostgreSQL + Redis | PostgreSQL para dados relacionais, Redis para cache e sessões |
| **Escalabilidade** | Réplicas horizontais | `docker compose up --scale booking-service=3` com NGINX (resolver 127.0.0.11) distribuindo carga dinamicamente |
| **Balanceamento de carga** | NGINX reverse proxy | Round-robin entre réplicas de cada serviço |
| **Execução concorrente/paralela** | Múltiplas instâncias | Cada serviço processa requisições em paralelo; locks distribuídos via Redis para reservas |
| **Simulação de múltiplos usuários** | k6 / Artillery | Scripts de load test simulando 50-200 usuários simultâneos fazendo reservas |
| **Tolerância a falhas** | Health checks + Retry + Circuit Breaker | `restart: unless-stopped`, health checks no Docker, retry com backoff exponencial, circuit breaker pattern |
| **Monitoramento / Logs** | Prometheus + Grafana + Winston | Métricas de cada serviço expostas via `/metrics`, dashboards Grafana, logs estruturados JSON |
| **Deploy com Docker Compose** | docker-compose.yml | Um único `docker compose up` sobe todo o sistema |

---

## Microsserviços Propostos

### 1. API Gateway (`api-gateway` - porta 4000)
- **Responsabilidade:** Ponto de entrada único para todas as requisições
- **Funcionalidades:**
  - Roteamento de requisições para os microsserviços corretos
  - Validação de JWT (middleware de autenticação)
  - Rate limiting via Redis
  - Request logging
  - CORS configuration
- **Telas que atende:** Todas (proxy)

### 2. Auth Service (`auth-service` - porta 4001)
- **Responsabilidade:** Autenticação e autorização
- **Funcionalidades:**
  - Registro de hóspedes (público)
  - Login de hóspedes e admins
  - Emissão e validação de JWT tokens
  - Gestão de usuários admin (Administrador, Recepção, Governança)
  - Refresh tokens via Redis
- **Telas que atende:** Login Admin, Usuários do Sistema
- **Endpoints:**
  - `POST /auth/register` - Registro de hóspede
  - `POST /auth/login` - Login
  - `POST /auth/refresh` - Refresh token
  - `GET /auth/users` - Listar usuários (admin)
  - `POST /auth/users` - Criar/convidar usuário (admin)
  - `PATCH /auth/users/:id` - Ativar/desativar usuário

### 3. Hotel Service (`hotel-service` - porta 4002)
- **Responsabilidade:** Gestão de hotéis, quartos e tipos
- **Funcionalidades:**
  - CRUD de quartos (101, 102, 103... conforme protótipo)
  - CRUD de tipos de quarto (Standard, Superior, Família, Suíte Master)
  - Configuração de tarifas e capacidade
  - Ativação/desativação de quartos
  - Cache de dados de quartos via Redis
- **Telas que atende:** Quartos (seleção público), Quartos Config (admin)
- **Endpoints:**
  - `GET /hotels/rooms` - Listar quartos
  - `POST /hotels/rooms` - Criar quarto
  - `PATCH /hotels/rooms/:num` - Atualizar quarto
  - `DELETE /hotels/rooms/:num` - Remover quarto
  - `GET /hotels/types` - Listar tipos de quarto
  - `PATCH /hotels/types/:id` - Atualizar tipo/tarifa

### 4. Booking Service (`booking-service` - porta 4003)
- **Responsabilidade:** Reservas e disponibilidade em tempo real
- **Funcionalidades:**
  - Verificação de disponibilidade (com cache Redis de 30s)
  - Criação de reservas com lock distribuído por quarto (`lock:room:{num}` via Redis SET NX EX + UUID)
  - Verificação de sobreposição de datas no banco dentro da trava
  - Liberação do lock via script Lua (verifica UUID antes de DEL)
  - Mapa de reservas (Gantt - admin)
  - Gestão de status (Pendente → Confirmada após pagamento → Hospedado)
  - Check-in / Check-out
  - Cálculo de ocupação
  - Publica eventos no RabbitMQ (booking.created, booking.checkin, booking.checkout)
- **Telas que atende:** Home (busca), Quartos (disponibilidade), Mapa de Reservas (admin)
- **Endpoints:**
  - `GET /bookings/availability` - Quartos disponíveis por período
  - `POST /bookings` - Criar reserva
  - `GET /bookings/map` - Mapa de reservas (admin)
  - `PATCH /bookings/:id/checkin` - Fazer check-in
  - `PATCH /bookings/:id/checkout` - Fazer check-out
  - `GET /bookings/:id` - Detalhes da reserva

### 5. Payment Service (`payment-service` - porta 4004)
- **Responsabilidade:** Processamento de pagamentos
- **Funcionalidades:**
  - Processamento de pagamento simulado (cartão de crédito e Pix)
  - Geração de código de confirmação (SA-XXXXX)
  - Registro de transações
  - Publica eventos no RabbitMQ (payment.confirmed, payment.failed)
- **Telas que atende:** Pagamento, Confirmação
- **Endpoints:**
  - `POST /payments` - Processar pagamento
  - `GET /payments/:bookingId` - Status do pagamento

### 6. Notification Service (`notification-service` - porta 4005)
- **Responsabilidade:** Consumidor de eventos e notificações
- **Funcionalidades:**
  - Consome filas do RabbitMQ (booking.created, payment.confirmed, etc.)
  - Atualiza status de reservas após pagamento
  - Envia emails de confirmação (simulado via log)
  - Registra histórico de notificações
- **Telas que atende:** Nenhuma diretamente (backend only)

---

## Estrutura de Pastas

```
av3-sistemas-distribuidos/
├── docker-compose.yml              # Orquestração de todos os containers
├── .env                            # Variáveis de ambiente
├── ARCHITECTURE.md                 # Este documento
│
├── nginx/
│   └── nginx.conf                  # Reverse proxy + load balancing
│
├── frontend/                       # React + Vite + TypeScript
│   ├── Dockerfile
│   ├── package.json
│   ├── vite.config.ts
│   ├── src/
│   │   ├── pages/                  # Páginas do protótipo
│   │   │   ├── Home.tsx            # Busca de quartos
│   │   │   ├── Rooms.tsx           # Seleção de tipo de quarto
│   │   │   ├── GuestForm.tsx       # Dados do hóspede
│   │   │   ├── Payment.tsx         # Pagamento (cartão/pix)
│   │   │   ├── Confirmation.tsx    # Reserva confirmada
│   │   │   └── admin/
│   │   │       ├── Login.tsx       # Login admin
│   │   │       ├── ReservationMap.tsx  # Mapa Gantt
│   │   │       ├── RoomsConfig.tsx    # Config de quartos
│   │   │       └── Users.tsx          # Gestão de usuários
│   │   ├── components/             # Componentes reutilizáveis
│   │   ├── services/               # Chamadas à API
│   │   ├── hooks/
│   │   ├── types/
│   │   └── App.tsx
│   └── public/
│
├── services/
│   ├── api-gateway/
│   │   ├── Dockerfile
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts            # Express server
│   │       ├── routes/             # Proxy routes
│   │       ├── middleware/         # Auth, rate limit, logging
│   │       └── config.ts
│   │
│   ├── auth-service/
│   │   ├── Dockerfile
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── routes/
│   │       ├── controllers/
│   │       ├── models/
│   │       └── utils/              # JWT helpers
│   │
│   ├── hotel-service/
│   │   ├── Dockerfile
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── routes/
│   │       ├── controllers/
│   │       └── models/
│   │
│   ├── booking-service/
│   │   ├── Dockerfile
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── routes/
│   │       ├── controllers/
│   │       ├── models/
│   │       └── events/             # RabbitMQ publisher
│   │
│   ├── payment-service/
│   │   ├── Dockerfile
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   └── src/
│   │       ├── index.ts
│   │       ├── routes/
│   │       ├── controllers/
│   │       └── events/             # RabbitMQ publisher
│   │
│   └── notification-service/
│       ├── Dockerfile
│       ├── package.json
│       ├── tsconfig.json
│       └── src/
│           ├── index.ts
│           ├── consumers/          # RabbitMQ consumers
│           └── handlers/
│
├── shared/                         # Tipos TypeScript compartilhados
│   ├── package.json
│   └── src/
│       ├── types.ts                # Interfaces: Room, Booking, Payment, User
│       └── constants.ts
│
├── database/
│   ├── init.sql                    # Schema inicial (tabelas, seed data)
│   └── migrations/
│
├── monitoring/
│   ├── prometheus.yml              # Config do Prometheus
│   └── grafana/
│       └── dashboards/
│           └── hotel-overview.json # Dashboard pré-configurado
│
├── tests/
│   ├── load-test.yml               # Config k6/Artillery
│   └── scenarios/
│       ├── booking-flow.js         # Simula fluxo completo de reserva
│       └── concurrent-booking.js   # Teste de concorrência
│
└── design/                         # Protótipo original
    ├── Hotel Prototipo.dc.html
    ├── support.js
    └── image-slot.js
```

---

## Stack Tecnológica

| Camada | Tecnologia | Justificativa |
|---|---|---|
| Frontend | React + Vite + TypeScript + Ant Design | Baseado no protótipo (usa estilo Ant Design) |
| Backend | Node.js + Express + TypeScript | Requisito do projeto |
| Banco de dados | PostgreSQL 16 | Dados relacionais (hotéis, quartos, reservas, pagamentos) |
| Cache | Redis 7 | Cache de disponibilidade, sessões JWT, locks distribuídos |
| Mensageria | RabbitMQ 3 | Comunicação assíncrona entre serviços (eventos) |
| Reverse Proxy | NGINX | Load balancing e roteamento |
| Monitoramento | Prometheus + Grafana | Métricas e dashboards em tempo real |
| Containerização | Docker + Docker Compose | Orquestração de todos os serviços |
| Load Testing | k6 | Simulação de múltiplos usuários |

---

## Banco de Dados (Schema Resumido)

```sql
-- Tipos de quarto
CREATE TABLE room_types (
    id VARCHAR(10) PRIMARY KEY,     -- 'std', 'sup', 'fam', 'mst'
    name VARCHAR(50) NOT NULL,       -- 'Standard', 'Superior', etc.
    capacity INT NOT NULL,
    price_per_night DECIMAL(10,2),
    description TEXT,
    amenities TEXT[]
);

-- Quartos
CREATE TABLE rooms (
    number VARCHAR(10) PRIMARY KEY,  -- '101', '102', etc.
    type_id VARCHAR(10) REFERENCES room_types(id),
    floor INT NOT NULL,
    active BOOLEAN DEFAULT true
);

-- Usuários (admin + hóspedes)
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255),
    role VARCHAR(20) NOT NULL,       -- 'admin', 'recepcao', 'governanca', 'guest'
    active BOOLEAN DEFAULT true,
    last_login TIMESTAMP
);

-- Reservas
CREATE TABLE bookings (
    id SERIAL PRIMARY KEY,
    code VARCHAR(20) UNIQUE,         -- 'SA-48213'
    room_number VARCHAR(10) REFERENCES rooms(number),
    guest_id INT REFERENCES users(id),
    guest_name VARCHAR(100),
    checkin_date DATE NOT NULL,
    checkout_date DATE NOT NULL,
    adults INT DEFAULT 1,
    children INT DEFAULT 0,
    status VARCHAR(20) DEFAULT 'pendente', -- pendente, confirmada, checkin, checkout, cancelada
    created_at TIMESTAMP DEFAULT NOW()
);

-- Pagamentos
CREATE TABLE payments (
    id SERIAL PRIMARY KEY,
    booking_id INT REFERENCES bookings(id),
    method VARCHAR(20) NOT NULL,     -- 'card', 'pix'
    amount DECIMAL(10,2) NOT NULL,
    status VARCHAR(20) DEFAULT 'pending', -- pending, confirmed, failed
    created_at TIMESTAMP DEFAULT NOW()
);
```

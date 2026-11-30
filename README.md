# Hotel Serra Azul - Sistema Distribuido de Reservas

Sistema de reservas de hotel construido com arquitetura de microsservicos, orquestrado via Docker Compose. Desenvolvido como trabalho da disciplina de Sistemas Distribuidos (AV3).

## Arquitetura

```
                        ┌──────────┐
                        │  NGINX   │ :80
                        │  (proxy) │
                        └────┬─────┘
                 ┌───────────┼───────────┐
                 ▼           ▼           ▼
           ┌──────────┐ ┌──────────┐ ┌──────────┐
           │ Frontend  │ │   API    │ │ Grafana  │
           │  React    │ │ Gateway  │ │          │
           │  :3000    │ │  :4000   │ │  :3001   │
           └──────────┘ └────┬─────┘ └──────────┘
                 ┌───────────┼───────────┬──────────┐
                 ▼           ▼           ▼          ▼
           ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐
           │   Auth   │ │  Hotel   │ │ Booking  │ │ Payment  │
           │ Service  │ │ Service  │ │ Service  │ │ Service  │
           │  :4001   │ │  :4002   │ │  :4003   │ │  :4004   │
           └────┬─────┘ └────┬─────┘ └──┬──┬────┘ └──┬──┬────┘
                │            │          │  │          │  │
                ▼            ▼          ▼  │          ▼  │
           ┌────────────────────────────┐  │  ┌─────────┘
           │       PostgreSQL           │  │  │
           │         :5432              │  ▼  ▼
           └────────────────────────────┘ ┌──────────┐ ┌──────────┐
                                          │  Redis   │ │ RabbitMQ │
                                          │  :6379   │ │  :5672   │
                                          └──────────┘ └────┬─────┘
                                                            ▼
                                                     ┌──────────┐
                                                     │Notificat.│
                                                     │ Service  │
                                                     │  :4005   │
                                                     └──────────┘
```

**13 containers** | **6 microsservicos** (Node.js/TypeScript/Express) | **3 replicas** do booking-service

---

## Pre-requisitos

| Ferramenta       | Versao minima | Para que serve                     |
|------------------|---------------|------------------------------------|
| Docker           | 24.0+         | Containers                         |
| Docker Compose   | 2.20+         | Orquestracao dos 13 containers     |
| k6 *(opcional)*  | 0.47+         | Testes de carga e fault injection  |
| Node.js *(opcional)* | 18+       | Desenvolvimento local sem Docker   |

> **Verificar instalacao:**
> ```bash
> docker --version
> docker compose version
> k6 version        # opcional
> ```

---

## Como rodar

### 1. Clonar o repositorio

```bash
git clone <url-do-repositorio>
cd av3-sistemas-distribuidos
```

### 2. Configurar variaveis de ambiente

```bash
cp .env.example .env
```

Edite o `.env` se quiser alterar senhas. Os valores padrao funcionam para desenvolvimento local.

### 3. Subir o sistema

```bash
docker compose up --build -d
```

A primeira execucao baixa as imagens e compila os servicos (~3-5 min). As seguintes sao rapidas.

### 4. Verificar se tudo subiu

```bash
docker compose ps
```

Todos os 13 containers devem estar `healthy` ou `running`:

| Container             | Porta exposta | Descricao                       |
|-----------------------|---------------|---------------------------------|
| nginx                 | 80            | Reverse proxy / load balancer   |
| frontend              | -             | React SPA (via NGINX)           |
| api-gateway           | -             | Roteamento + JWT + rate limit   |
| auth-service          | -             | Autenticacao e usuarios         |
| hotel-service         | -             | Quartos e tipos                 |
| booking-service (x3)  | -             | Reservas + locks distribuidos   |
| payment-service       | -             | Pagamentos simulados            |
| notification-service  | -             | Consumidor de eventos RabbitMQ  |
| postgres              | 5432          | Banco de dados principal        |
| redis                 | 6379          | Cache + sessoes + locks         |
| rabbitmq              | 5672 / 15672  | Message broker                  |
| prometheus            | 9090          | Coleta de metricas              |
| grafana               | 3001          | Dashboards de monitoramento     |

### 5. Acessar

| URL                                   | O que e                          |
|---------------------------------------|----------------------------------|
| http://localhost                       | Frontend (pagina do hotel)       |
| http://localhost/admin/login           | Painel administrativo            |
| http://localhost:15672                 | RabbitMQ Management (hotel / hotel_rmq_2026) |
| http://localhost:9090                  | Prometheus                       |
| http://localhost:3001                  | Grafana (admin / admin)          |

**Login admin:** `admin@serraazul.com.br` / `admin123`

---

## Fluxo de reserva

1. **Home** - Hóspede busca quartos disponiveis (datas + adultos + criancas)
2. **Quartos** - Seleciona tipo de quarto (Standard, Superior, Familia, Suite Master)
3. **Dados** - Preenche nome, email, telefone
4. **Pagamento** - Escolhe cartao ou PIX (simulado - qualquer dado e aceito)
5. **Confirmacao** - Recebe codigo SA-XXXXX

Internamente:
- Booking-service adquire lock distribuido no Redis (`SET NX EX`) para o quarto
- Verifica sobreposicao de datas no PostgreSQL dentro da trava
- Publica `booking.created` no RabbitMQ
- Payment-service processa pagamento e publica `payment.confirmed`
- Notification-service consome o evento e atualiza status para "confirmada"

---

## Escalabilidade

O booking-service roda com 3 replicas por padrao. Para alterar:

```bash
docker compose up -d --scale booking-service=5
```

O NGINX descobre as replicas automaticamente via DNS do Docker (`resolver 127.0.0.11`).

---

## Monitoramento

### Prometheus (metricas)

Cada servico expoe `/metrics` com metricas prom-client:

- `http_requests_total` - Total de requests por metodo, rota e status
- `http_request_duration_seconds` - Histograma de latencia
- `bookings_created_total` - Reservas criadas com sucesso
- `booking_creation_duration_seconds` - Duracao do fluxo de reserva
- `lock_contention_total{reason}` - Falhas de lock (busy / unavailable)
- `payments_processed_total{status,method}` - Pagamentos por status e metodo
- `events_processed_total{event_type}` - Eventos consumidos pelo notification-service

### Grafana (dashboards)

Acesse `http://localhost:3001` (admin/admin). O dashboard **Hotel Reservation System** vem pre-configurado com 7 paineis:

1. Request Rate por servico
2. p95 latencia por servico
3. Taxa de criacao de reservas
4. Taxa de sucesso de pagamentos (gauge %)
5. Lock contention por motivo
6. Eventos processados por tipo
7. Taxa de erros 5xx

---

## Testes de carga

Requerem [k6](https://k6.io/) instalado na maquina host.

### Fluxo completo (booking + payment)

```bash
k6 run -e BASE_URL=http://localhost/api tests/scenarios/booking-flow.js
```

### Concorrencia (mesmo quarto, mesmas datas)

```bash
k6 run -e BASE_URL=http://localhost/api tests/scenarios/concurrent-booking.js
```

### Experimentos completos (E1, E2, E3)

```bash
bash tests/run-experiments.sh
```

Gera resultados em `resultados/` (JSON + logs + relatorios).

### Fault injection

```bash
# F4 - RabbitMQ down (testa reconexao)
bash tests/run-f4-windowed.sh

# F5 - Redis down (testa fail-closed)
bash tests/run-f5-windowed.sh
```

### Resetar banco antes de testes

```bash
bash tests/reset-db.sh
```

---

## Estrutura do projeto

```
av3-sistemas-distribuidos/
├── docker-compose.yml           # Orquestracao dos 13 containers
├── .env                         # Variaveis de ambiente (nao commitado)
├── .env.example                 # Template de variaveis
├── ARCHITECTURE.md              # Diagramas e detalhes da arquitetura
├── SPECS.md                     # Especificacoes do trabalho
│
├── frontend/                    # React + Vite + TypeScript + Ant Design
│   ├── Dockerfile
│   └── src/
│       ├── pages/               # Home, Rooms, GuestForm, Payment, Confirmation
│       │   └── admin/           # Login, ReservationMap, RoomsConfig, Users
│       ├── components/          # Componentes reutilizaveis
│       └── services/            # Chamadas HTTP a API
│
├── services/
│   ├── api-gateway/             # Roteamento, JWT, rate limit
│   ├── auth-service/            # Login, registro, gestao de usuarios
│   ├── hotel-service/           # CRUD de quartos e tipos
│   ├── booking-service/         # Reservas, disponibilidade, locks Redis
│   ├── payment-service/         # Processamento de pagamentos simulado
│   └── notification-service/    # Consumidor RabbitMQ, atualiza status
│
├── shared/                      # Tipos TypeScript compartilhados
├── database/
│   └── init.sql                 # Schema + seed data (quartos, admin, tipos)
│
├── nginx/
│   └── nginx.conf               # Reverse proxy + load balancing
│
├── monitoring/
│   ├── prometheus.yml           # Scrape config de todos os servicos
│   └── grafana/
│       └── dashboards/
│           └── hotel-overview.json  # Dashboard pre-configurado
│
├── tests/
│   ├── reset-db.sh              # Limpa banco para testes
│   ├── run-experiments.sh       # Script de experimentos (E1/E2/E3)
│   ├── run-f4-windowed.sh       # Fault injection RabbitMQ
│   ├── run-f5-windowed.sh       # Fault injection Redis
│   └── scenarios/
│       ├── booking-flow.js      # k6 - fluxo completo
│       ├── concurrent-booking.js # k6 - concorrencia
│       └── f5-windowed.js       # k6 - metricas por janela temporal
│
└── resultados/                  # Saida dos experimentos (nao commitado)
    └── RESUMO.md                # Resumo dos resultados experimentais
```

---

## Stack tecnologica

| Camada        | Tecnologia                | Versao  |
|---------------|---------------------------|---------|
| Frontend      | React + Vite + Ant Design | React 18 |
| Backend       | Node.js + Express + TS    | Node 18  |
| Banco         | PostgreSQL                | 16       |
| Cache/Locks   | Redis                     | 7        |
| Mensageria    | RabbitMQ                  | 3        |
| Proxy         | NGINX                     | 1.25     |
| Metricas      | Prometheus                | 2.48     |
| Dashboards    | Grafana                   | 10.2     |
| Load test     | k6                        | 0.47+    |
| Container     | Docker + Docker Compose   | 24+      |

---

## Parar o sistema

```bash
docker compose down
```

Para remover tambem os volumes (banco, metricas, dashboards):

```bash
docker compose down -v
```

---

## Troubleshooting

| Problema | Solucao |
|----------|---------|
| Container reiniciando em loop | `docker compose logs <servico>` para ver o erro |
| Porta 80 em uso | Parar outro servidor web ou mudar a porta no docker-compose.yml |
| Booking retorna 503 | Redis esta fora. Verificar: `docker compose ps redis` |
| Booking retorna 409 | Lock ocupado (outro request no mesmo quarto). Tente novamente |
| "No data" no Grafana | Gerar trafego primeiro: `k6 run tests/scenarios/booking-flow.js` |
| Login admin falha | Verificar se JWT_SECRET e o mesmo no .env (usado por auth-service e api-gateway) |

---

## Licenca

Projeto academico - Sistemas Distribuidos (AV3).
# SDP-HOTEIS

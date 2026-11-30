# SPECS - Status do Projeto

> Sistema Distribuído de Reserva de Hotéis - Pousada Serra Azul

## Status Geral: Backend + Frontend Completos (135 testes passando)

---

## Componentes

### Infraestrutura

| Componente | Status | Arquivos | Notas |
|---|---|---|---|
| Docker Compose | DONE | `docker-compose.yml` | 13 containers, build context na raiz |
| NGINX | DONE | `nginx/nginx.conf` | resolver 127.0.0.11 para scaling dinâmico |
| PostgreSQL Schema | DONE | `database/init.sql` | Tabelas + seed data do protótipo |
| Prometheus | DONE | `monitoring/prometheus.yml` | Scrape todos os serviços |
| Grafana | DONE | `monitoring/grafana/` | Dashboard + datasource provisionados |
| .env | DONE | `.env` | Variáveis de ambiente |
| .dockerignore | DONE | `.dockerignore` | Exclui node_modules, tests, etc. |

### Shared

| Componente | Status | Arquivos | Notas |
|---|---|---|---|
| Types | DONE | `shared/src/types.ts` | Interfaces: Room, Booking, Payment, User, Events |
| Constants | DONE | `shared/src/constants.ts` | Redis keys, RabbitMQ queues, Lua unlock script |

### Microsserviços

| Serviço | Status | Porta | Testes | Notas |
|---|---|---|---|---|
| API Gateway | DONE | 4000 | 16 passed | Proxy, JWT auth, rate limit Redis, CORS |
| Auth Service | DONE | 4001 | 34 passed | JWT, bcrypt, roles (admin/recepcao/governanca/guest) |
| Hotel Service | DONE | 4002 | 25 passed | CRUD rooms/types, Redis cache 30s |
| Booking Service | DONE | 4003 | 33 passed | Lock por quarto, overlap check no DB, Lua unlock |
| Payment Service | DONE | 4004 | 16 passed | Simulado, 5% falha, publica payment.confirmed |
| Notification Service | DONE | 4005 | 11 passed | Consome payment.confirmed → confirma reserva |

### Frontend

| Componente | Status | Notas |
|---|---|---|
| React + Vite + Ant Design | DONE | 5 páginas públicas + 4 admin, proxy dev, Dockerfile multi-stage |
| Home | DONE | Hero + busca com DatePicker, contadores de hóspedes |
| Rooms (Disponibilidade) | DONE | Resultados com Steps stepper, card por quarto |
| GuestForm | DONE | Formulário de hóspede com sidebar resumo |
| Payment | DONE | Card/Pix, chama createBooking → processPayment |
| Confirmation | DONE | Status polling, resultado sucesso/falha |
| Admin Login | DONE | Login com gradient background |
| Admin ReservationMap | DONE | Gantt chart 14 dias, barras de booking, modals check-in/out |
| Admin RoomsConfig | DONE | CRUD quartos/tipos com tabs |
| Admin Users | DONE | Gestão de usuários com role tags |

### Testes de Carga

| Teste | Status | Arquivo | Notas |
|---|---|---|---|
| Booking Flow | DONE | `tests/scenarios/booking-flow.js` | Ramp 10→50→100 VUs, fluxo completo |
| Concurrent Booking | DONE | `tests/scenarios/concurrent-booking.js` | 20 VUs simultâneos no mesmo quarto |

---

## Fluxo Crítico: Reserva com Lock Distribuído

```
1. Cliente solicita reserva (POST /bookings)
2. Booking Service encontra quarto livre do tipo solicitado
3. SET lock:room:{num} <uuid> NX EX 10  ← Lock por QUARTO (não por datas)
4. Se lock falha → 409 Conflict
5. DENTRO do lock: SELECT overlap check no PostgreSQL
   - WHERE room_number = $1 AND checkin_date < $2 AND checkout_date > $3
     AND status NOT IN ('cancelada', 'checkout')
6. Se overlap → releaseLock → 409
7. INSERT booking (status = 'pendente')
8. EVAL Lua unlock (verifica UUID antes de DEL)
9. Publish booking.created → RabbitMQ
10. Cliente envia pagamento (POST /payments)
11. Payment Service processa → publish payment.confirmed
12. Notification Service consome payment.confirmed
13. UPDATE booking SET status = 'confirmada'  ← SÓ APÓS PAGAMENTO
```

## Decisões Técnicas

- **Lock por quarto (não por datas):** Evita race condition com reservas parcialmente sobrepostas
- **Lua unlock com UUID:** Garante que só quem adquiriu o lock pode liberá-lo
- **Confirmação após pagamento:** Booking nasce 'pendente', só vira 'confirmada' via evento payment.confirmed
- **NGINX resolver:** `resolver 127.0.0.11 valid=10s` permite scaling dinâmico sem restart
- **13 containers:** NGINX, Frontend, API Gateway, Auth, Hotel, Booking, Payment, Notification, PostgreSQL, Redis, RabbitMQ, Prometheus, Grafana
- **Imports `@shared/*`:** Todos os serviços usam alias `@shared/*` via tsconfig-paths com resolução dual (local + Docker)
- **Docker Compose validado:** `docker compose config` OK, 13 serviços com build context correto

---

## Próximos Passos (requer Docker rodando)

1. **`docker compose up --build`** - Build e subir todos os 13 containers
2. **Testar fluxo completo** - Criar reserva via frontend, verificar lock, pagamento, confirmação
3. **`docker compose up --scale booking-service=3`** - Testar scaling com NGINX
4. **`k6 run tests/scenarios/concurrent-booking.js`** - Validar lock distribuído sob carga
5. **`k6 run tests/scenarios/booking-flow.js`** - Load test do fluxo completo

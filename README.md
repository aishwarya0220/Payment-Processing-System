# Payment Processing System

An event-driven microservices backend for orders and payments. It shows idempotent payment APIs, the transactional outbox pattern and asynchronous notifications over RabbitMQ, with a small demo UI to watch it work.

**Stack:** Node.js · Express · TypeScript · PostgreSQL · Prisma · Redis · RabbitMQ · Docker Compose · Nginx

**Demo**: https://drive.google.com/file/d/1IGBWwH2Pq0HQB3IGXbENZ2Oz5mpXEWIU/view?usp=sharing

## Highlights

- **Idempotent payments:** the same Idempotency-Key never changes payment state twice. In testing, calling the API 50 times with one key produced a single payment record.
- **Transactional outbox:** the payment row and its event are written in one database transaction, so a payment is never saved without its event (and never an event without a payment).
- **Event-driven decoupling:** the notification service consumes `payment.succeeded` events from RabbitMQ and knows nothing about the order or payment services.
- **Failure handling:** a mock gateway simulates card declines and gateway timeouts, and the order is marked `FAILED` with no event published.

## Architecture

```mermaid
flowchart LR
    Client --> Nginx
    Nginx --> Order[Order service :3001]
    Nginx --> Notif[Notification service :3003]
    Order -->|HTTP + Idempotency-Key| Payment[Payment service :3002]
    Order --> OrderDB[(order_db)]
    Payment --> PaymentDB[(payment_db: payments + outbox)]
    Payment <--> Redis[(Redis idempotency cache)]
    Payment -->|outbox worker publishes| MQ{{RabbitMQ: payment.events}}
    MQ --> Notif
```

**Request flow**

1. `POST /order` with an `Idempotency-Key` header creates an order as `PENDING_PAYMENT`.
2. The order service calls the payment service with the same key.
3. The payment service checks Redis for the key. If it finds a result, it returns the original payment.
4. Otherwise it charges the mock gateway, then in one transaction saves the payment and (on success) an outbox event.
5. The order is marked `PAID`, or `FAILED` if the payment failed.
6. A worker polls the outbox every second and publishes pending events to RabbitMQ. The notification service consumes them.

## How idempotency works

Two layers protect against duplicate payments:

1. **Redis cache (fast path):** after a successful payment the response is cached for 1 hour under the key. Repeats return it without touching the gateway.
2. **Unique constraint (safety net):** `Payments.idempotency_key` is `UNIQUE`. If two requests with the same key race past the cache, the database rejects the second insert (Prisma error `P2002`) and the service returns the existing payment.

Failed payments (declined or timeout) are not stored, so the same key can be retried after a failure.

## Try it

```bash
docker compose up --build
# create the tables (once)
docker compose exec order-service npx prisma migrate deploy --config prisma7.config.ts
docker compose exec payment-service npx prisma migrate deploy --config prisma7.config.ts
```

Open `http://localhost/` for the demo UI: an order form, a live order timeline, a panel showing events received by the notification consumer, and a **Simulate payment failure** button. Reusing the same key shows the original payment being replayed.

Or use curl:

```bash
curl -X POST http://localhost/order \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-key-1" \
  -d '{"user_id":"user_1","amount":"49.99"}'
```

Amounts `402` and `502` make the mock gateway return a card decline and a timeout. About 5% of other requests fail randomly(Math.random()) with a timeout.

**Idempotency check:** send the same request many times, then count payments for the key:

```sql
SELECT count(*) FROM "Payments" WHERE idempotency_key = 'demo-key-1';   -- 1
```

## Services

| Service | Port | Responsibility |
| --- | --- | --- |
| Order | 3001 | Creates orders, calls payment, updates order status |
| Payment | 3002 | Charges the gateway, stores payments, writes outbox events, publishes to RabbitMQ |
| Notification | 3003 | Consumes `payment.succeeded` from `notification.queue`, exposes `GET /notification/events` for the demo UI |
| Nginx | 80 | API gateway and static demo page |
| PostgreSQL, Redis, RabbitMQ | 5432, 6379, 5672 | Data, idempotency cache, message broker |

## Tech stack

Node.js, Express, TypeScript, Prisma (PostgreSQL), Redis, RabbitMQ (topic exchange `payment.events`), Nginx, Docker Compose.

## Known limitations and next steps

- The order service creates a new order row for every request. It does not yet use the idempotency key, so repeated requests create extra orders even though only one payment exists. Fix: store the key on `Orders` and return the existing order for a repeated key.
- The outbox worker gives at-least-once delivery, so consumers should be idempotent.
- Failed payments are not recorded, and there is no reconciliation job for orders stuck in `PENDING_PAYMENT`.
- Secrets are hardcoded for local development. Move them to environment variables before deploying.
- Planned: deployment to AWS (EC2 with Docker Compose), tests, and a dead-letter queue for failed events.

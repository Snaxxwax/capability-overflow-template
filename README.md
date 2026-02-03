# Capability Overflow MVP

Infrastructure for execution-verified AI capabilities.

## Architecture

- **Backend**: Fastify API server (TypeScript/Node.js)
- **Worker**: Gauntlet verification processor (TypeScript/Node.js)
- **Queue**: Redis + BullMQ
- **Database**: PostgreSQL
- **Sandbox**: Docker (Python 3.11, seccomp, non-root)

## Data Flow

1. POST `/submit` receives code + manifest
2. Computes SHA256 content_hash
3. Stores capability (PENDING) with hash + manifest only
4. Enqueues job with code in Redis (transient)
5. Worker runs Gauntlet phases 1-4
6. Updates status (VERIFIED/REJECTED/QUARANTINED)
7. Mints cryptographic receipt for verified capabilities

**Code is NEVER persisted to disk or database**. It exists only during verification in the Redis job queue.

## Setup

### 1. Initialize database schema

```bash
docker compose up -d postgres
docker compose exec postgres psql -U postgres -d capability_overflow -f /docker-entrypoint-initdb.d/schema.sql
```

Alternatively, run manually:
```bash
cat backend/db/schema.sql | docker compose exec -T postgres psql -U postgres -d capability_overflow
```

### 2. Build sandbox image

```bash
docker build -t capability-sandbox:latest ./sandbox
```

### 3. Set environment variables

```bash
export RECEIPT_SIGNING_KEY="your-secure-key-here"
```

### 4. Start services

```bash
docker compose up --build
```

## Development

### Backend
```bash
cd backend
npm install
npm run dev
```

### Worker
```bash
cd worker
npm install  
npm run dev
```

## API Endpoints

- `POST /submit` - Submit capability for verification
- `GET /status/:id` - Get capability status
- `POST /verify-receipt` - Verify receipt signature

## Gauntlet Phases

1. **Static Validation**: Manifest schema, forbidden imports, `run` entrypoint
2. **Determinism**: 3x execution with identical outputs
3. **Adversarial Stress**: Edge cases (empty, null, 1MB string, injection, malformed)
4. **Resource Profiling**: CPU ≤5s, Memory ≤ declared max

## Database Schema

- `capabilities`: id, content_hash (unique), manifest (JSONB), status, created_at
- `receipts`: id, capability_id (FK), environment_hash, test_suite_hash, metrics (JSONB), signature (HMAC-SHA256), valid_until

## Security

- All submissions treated as hostile
- Docker sandbox: non-root, seccomp, network isolation, memory limits
- No code persistence (transient in Redis queue only)
- Cryptographic receipts with HMAC-SHA256
- Timing-safe signature verification

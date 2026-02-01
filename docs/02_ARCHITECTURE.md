# System Architecture

## 1. Stack
- Backend: Node.js (TypeScript) + Fastify
- DB: PostgreSQL
- Queue: Redis + BullMQ
- Sandbox: Docker (non-root, seccomp)
- CLI: Node.js

---

## 2. Core Components
- API Server
- Verification Worker ("Gauntlet")
- Capability Registry
- Receipt Signer
- CLI Client

---

## 3. Capability State Machine

PENDING
  ↓
SANDBOXING
  ↓
VERIFIED
REJECTED
QUARANTINED

QUARANTINED = infrastructure error / indeterminate verification outcome (not a code failure)

---

## 4. Database Schema

### capabilities
- id (UUID)
- content_hash (SHA256, UNIQUE)
- manifest (JSONB)
- status (ENUM)
- created_at

### receipts
- id (UUID)
- capability_id (FK)
- environment_hash
- test_suite_hash
- metrics (JSONB)
- signature (HMAC-SHA256)
- valid_until

---

## 5. Data Flow
1. Submit → DB (PENDING) → Queue
2. Worker → Sandbox → Execute tests
3. Pass → VERIFIED + Receipt
4. Fail → REJECTED or QUARANTINED

-- Capability Overflow PostgreSQL Schema
-- Source: 02_ARCHITECTURE.md, 04_MANIFEST_SCHEMA.json

-- Required for gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Capability status enum (from 02_ARCHITECTURE.md Section 3)
CREATE TYPE capability_status AS ENUM (
  'PENDING',
  'SANDBOXING',
  'VERIFIED',
  'REJECTED',
  'QUARANTINED'
);

-- Capabilities table (from 02_ARCHITECTURE.md Section 4)
CREATE TABLE capabilities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content_hash VARCHAR(64) NOT NULL UNIQUE,
  code TEXT NOT NULL,           -- Phase B: artifact source for execution
  manifest JSONB NOT NULL,
  status capability_status NOT NULL DEFAULT 'PENDING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Receipts table (from 02_ARCHITECTURE.md Section 4)
CREATE TABLE receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  capability_id UUID NOT NULL REFERENCES capabilities(id),
  environment_hash VARCHAR(64) NOT NULL,
  test_suite_hash VARCHAR(64) NOT NULL,
  metrics JSONB NOT NULL,
  signature VARCHAR(64) NOT NULL,
  valid_until TIMESTAMPTZ
);

-- Indexes
CREATE INDEX idx_capabilities_content_hash ON capabilities(content_hash);
CREATE INDEX idx_capabilities_status ON capabilities(status);
CREATE INDEX idx_receipts_capability_id ON receipts(capability_id);

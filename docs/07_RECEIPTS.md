# Verification Receipts

A receipt is a cryptographic proof that a capability was successfully verified
under specific conditions.

Receipts are **proof of verification, not trust**.

---

## What a Receipt Certifies

A receipt certifies the following properties at verification time:

- capability content hash
- capability version
- test suite hash
- execution environment hash
- execution metrics
- verification timestamp

---

## Receipt Signature

Each receipt includes a cryptographic signature.

- **Algorithm:** HMAC-SHA256
- **Signing Key:** Environment variable `RECEIPT_SIGNING_KEY`
- **Key Scope:** Server-side only; never exposed via API or CLI

### Signed Payload (Canonical Order)

The HMAC is computed over the UTF-8 concatenation of the following fields,
in this exact order, separated by the `|` character:

capability_id | environment_hash | test_suite_hash | metrics_hash | valid_until


Where:

- `metrics_hash` is the SHA256 hash of the canonical JSON serialization of the
  `metrics` object
- Canonical JSON serialization means:
  - keys sorted lexicographically
  - no insignificant whitespace
  - UTF-8 encoding

---

## Receipt Validity and Invalidation

A receipt is considered **valid** if and only if:

- The HMAC signature verifies using `RECEIPT_SIGNING_KEY`
- The signed payload hashes match the current:
  - capability content
  - test suite
  - execution environment

Receipts are **invalidated automatically** when any of the following change:

- capability code
- test suite
- execution environment

Hash mismatch is the **authoritative invalidation mechanism**.

---

## valid_until Semantics

- `valid_until` MAY be `NULL`
- Time-based expiration is optional in the MVP
- Hash-based invalidation takes precedence over time-based expiry

Future revisions MAY introduce mandatory time-based expiration, but this is
explicitly out of scope for the MVP.

---

## Security Posture

- Receipts MUST NOT be accepted without signature verification
- Receipts MUST NOT be reused across differing environments
- Failure to verify a receipt MUST be treated as verification failure

Receipts provide evidence of past verification, not guarantees of future safety.
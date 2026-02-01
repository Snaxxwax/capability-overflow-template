# The Gauntlet Protocol

All submissions are hostile by default.

---

## Phase 1: Static Validation
- Manifest conforms to schema
- Code exposes `run`
- No forbidden imports (Denylist)

**Forbidden Imports:**
- `os`
- `sys`
- `subprocess`
- `socket`
- `requests`
- `urllib`
- `http`
- `pickle`
- `importlib`

FAIL → REJECTED

---

## Phase 2: Determinism
- Run same input 3x
- Outputs must match exactly

FAIL → REJECTED

---

## Phase 3: Adversarial Stress
Inputs:
- empty
- null
- 1MB string
- prompt injection payload
- malformed JSON

Expect:
- handled error
- no crash
- no env leakage

FAIL → REJECTED

---

## Phase 4: Resource Profiling
- CPU time ≤ 5s
- Memory ≤ declared max

FAIL → REJECTED
(Note: QUARANTINED is reserved for infrastructure errors only)
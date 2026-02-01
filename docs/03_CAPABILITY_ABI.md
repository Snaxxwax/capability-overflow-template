# Capability ABI Specification

## Entrypoint
All capabilities MUST expose:

Language: Python 3.11
Function: run
Signature:
  def run(input: dict) -> dict | CapabilityError

---

## Constraints
- No network access unless declared
- No filesystem writes outside /tmp
- No env var access
- No subprocesses
- Deterministic output required

---

## Error Handling
Failures must return:
{
  "error_type": "...",
  "message": "...",
  "recoverable": true | false
}

Crashes or timeouts = automatic failure.

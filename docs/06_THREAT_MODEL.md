# Threat Model

Assume all submitted capabilities are malicious.

Attack vectors include:
- prompt injection
- fork bombs
- memory exhaustion
- sandbox escape
- env var exfiltration
- infinite loops

False negatives are worse than false positives.

Verification must fail closed.

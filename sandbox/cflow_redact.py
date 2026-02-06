"""
cflow_redact.py
Deterministic redaction engine for Capability Overflow (v1).
Location-keyed tokens ensure stable cassettes across secret rotation.
"""
import json
import re
from typing import Any, Dict, List, Optional, Tuple

PROFILE_VERSION = "1.0"

SENSITIVE_HEADERS = {
    "authorization",
    "proxy-authorization",
    "x-api-key",
    "api-key",
    "cookie",
    "set-cookie",
    "x-amz-security-token",
}

SENSITIVE_JSON_KEYS = {
    "password",
    "secret",
    "token",
    "api_key",
    "access_key",
}

PATTERNS = [
    (r"(sk_live_[0-9a-zA-Z]{24})", "STRIPE"),
    (r"(ghp_[0-9a-zA-Z]{36})", "GITHUB"),
    (r"(AKIA[0-9A-Z]{16})", "AWS_ID"),
    (r"Bearer\s+([a-zA-Z0-9\-\._~\+/]{20,})", "BEARER"),
]

class Redactor:
    def __init__(self) -> None:
        # Value map only used to keep identical secrets consistent within a single redaction pass.
        self._value_map: Dict[str, str] = {}

    def _token_for_location(self, location_key: str, type_hint: str) -> str:
        # Stable token based on location; independent of actual secret value.
        return f"{{{{SECRET:{type_hint}:{location_key}}}}}"

    def _token_for_value(self, value: str, location_key: str, type_hint: str) -> str:
        # Ensure identical values map consistently within the same request/response.
        if value in self._value_map:
            return self._value_map[value]
        token = self._token_for_location(location_key, type_hint)
        self._value_map[value] = token
        return token

    def redact_headers(self, headers: Dict[str, str]) -> Dict[str, str]:
        out: Dict[str, str] = {}
        for k, v in (headers or {}).items():
            lk = k.lower()
            if lk in SENSITIVE_HEADERS:
                out[k] = self._token_for_location(f"header:{lk}", "HEADER")
            else:
                out[k] = self.redact_text(str(v), f"header:{lk}")
        return out

    def redact_json(self, body: Any, path: str = "$") -> Any:
        if isinstance(body, dict):
            out: Dict[str, Any] = {}
            for k, v in body.items():
                out[k] = self._redact_json_kv(k, v, f"{path}.{k}")
            return out
        if isinstance(body, list):
            return [self.redact_json(v, f"{path}[{i}]") for i, v in enumerate(body)]
        if isinstance(body, str):
            return self.redact_text(body, path)
        return body

    def _redact_json_kv(self, key: str, value: Any, path: str) -> Any:
        lk = key.lower()
        for sens in SENSITIVE_JSON_KEYS:
            if sens in lk:
                if isinstance(value, str):
                    return self._token_for_location(f"json:{path}", "JSON")
                return value
        return self.redact_json(value, path)

    def redact_text(self, text: str, location_key: str) -> str:
        # Location-keyed tokens (stable across secret rotation).
        for pattern, type_hint in PATTERNS:
            def replacer(match: re.Match) -> str:
                if match.groups():
                    secret = match.group(1)
                    token = self._token_for_value(secret, f"regex:{type_hint}", type_hint)
                    return match.group(0).replace(secret, token)
                return self._token_for_location(f"regex:{type_hint}", type_hint)

            text = re.sub(pattern, replacer, text)
        return text


def redact_request(headers: Dict[str, str], body_bytes: Optional[bytes]) -> Tuple[Dict[str, str], Optional[bytes]]:
    redactor = Redactor()

    r_headers = redactor.redact_headers(headers)

    r_body = body_bytes
    if body_bytes:
        try:
            body_str = body_bytes.decode("utf-8")
            json_obj = json.loads(body_str)
            r_json = redactor.redact_json(json_obj)
            r_body = json.dumps(r_json, sort_keys=True, separators=(",", ":")).encode("utf-8")
        except (UnicodeDecodeError, json.JSONDecodeError):
            try:
                body_str = body_bytes.decode("utf-8")
                r_body_str = redactor.redact_text(body_str, "body:text")
                r_body = r_body_str.encode("utf-8")
            except UnicodeDecodeError:
                pass

    return r_headers, r_body

"""
cflow_http.py
Deterministic HTTP client for Capability Overflow (record/replay VCR).
"""
import os
import json
import hashlib
import base64
import urllib.request
import urllib.error
import urllib.parse
from typing import Dict, Optional, Any

import cflow_redact

VCR_MODE = os.environ.get("COFLOW_VCR_MODE", "replay")  # record|replay
VCR_PATH = os.environ.get("COFLOW_VCR_PATH", "/mnt/cassette/network.vcr.json")

ALLOW_DOMAINS = [d.strip() for d in os.environ.get("COFLOW_ALLOW_DOMAINS", "").split(",") if d.strip()]

DROP_REQ_HEADERS = set(h.strip().lower() for h in os.environ.get(
    "COFLOW_DROP_REQUEST_HEADERS",
    "user-agent,x-request-id,traceparent,x-amzn-trace-id,date"
).split(",") if h.strip())

class VCRViolation(Exception):
    pass


def _domain_allowed(host: str) -> bool:
    host = host.lower()
    for pat in ALLOW_DOMAINS:
        pat = pat.lower()
        if pat == "*":
            return True
        if pat.startswith("*."):
            suffix = pat[1:]  # ".stripe.com"
            if host.endswith(suffix) and host != suffix.lstrip("."):
                return True
        if host == pat:
            return True
    return False


def _normalize_url(url: str) -> str:
    u = urllib.parse.urlsplit(url)
    scheme = u.scheme.lower() or "https"
    host = (u.hostname or "").lower()
    port = u.port
    path = u.path or "/"
    query = urllib.parse.parse_qsl(u.query, keep_blank_values=True)
    query.sort(key=lambda kv: (kv[0], kv[1]))
    query_str = urllib.parse.urlencode(query, doseq=True)

    netloc = host
    if port and not ((scheme == "https" and port == 443) or (scheme == "http" and port == 80)):
        netloc = f"{host}:{port}"

    return urllib.parse.urlunsplit((scheme, netloc, path, query_str, ""))


def _normalize_headers(headers: Dict[str, str]) -> Dict[str, str]:
    out: Dict[str, str] = {}
    for k, v in (headers or {}).items():
        lk = k.lower().strip()
        if lk in DROP_REQ_HEADERS:
            continue
        out[lk] = " ".join(str(v).strip().split())
    return out


def _fingerprint(method: str, url: str, headers: Dict[str, str], data: Optional[bytes]) -> str:
    m = method.upper()
    url_n = _normalize_url(url)
    headers_n = _normalize_headers(headers)
    body_b64 = base64.b64encode(data or b"").decode("ascii")

    payload = {
        "method": m,
        "url": url_n,
        "headers": headers_n,
        "body_b64": body_b64,
    }
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def _load_cassette() -> Dict[str, Any]:
    if not os.path.exists(VCR_PATH):
        return {"vcr_version": "1.0", "interactions": []}
    with open(VCR_PATH, "rb") as f:
        return json.loads(f.read().decode("utf-8"))


def _write_cassette(cass: Dict[str, Any]) -> None:
    interactions = cass.get("interactions", [])
    interactions.sort(key=lambda i: i.get("id", ""))
    cass["interactions"] = interactions
    raw = json.dumps(cass, sort_keys=True, indent=2, separators=(",", ": ")).encode("utf-8")
    with open(VCR_PATH, "wb") as f:
        f.write(raw)


def request(method: str, url: str, headers: Dict[str, str] = None, data: Optional[bytes] = None) -> Dict[str, Any]:
    headers = headers or {}

    # Redact + normalize for stable fingerprints across secret rotation
    safe_req_headers, safe_req_body = cflow_redact.redact_request(headers, data)
    interaction_id = _fingerprint(method, url, safe_req_headers, safe_req_body)

    if VCR_MODE == "replay":
        cass = _load_cassette()
        idx = {i["id"]: i for i in cass.get("interactions", [])}
        hit = idx.get(interaction_id)
        if not hit:
            raise VCRViolation(f"VCR Miss: {method} {url}")
        body = base64.b64decode(hit["response"]["body_b64"])
        return {"status": hit["response"]["status"], "headers": hit["response"]["headers"], "body": body}

    if VCR_MODE != "record":
        raise ValueError(f"Unknown COFLOW_VCR_MODE={VCR_MODE}")

    host = urllib.parse.urlsplit(url).hostname or ""
    if ALLOW_DOMAINS and not _domain_allowed(host):
        raise VCRViolation(f"Domain not allowed: {host}")

    req = urllib.request.Request(url, data=data, headers=headers, method=method.upper())
    try:
        with urllib.request.urlopen(req) as resp:
            status = resp.getcode()
            resp_headers = {k.lower(): v for k, v in dict(resp.info()).items()}
            resp_body = resp.read()
    except urllib.error.HTTPError as e:
        status = e.code
        resp_headers = {k.lower(): v for k, v in dict(e.headers).items()}
        resp_body = e.read()

    safe_resp_headers, safe_resp_body = cflow_redact.redact_request(resp_headers, resp_body)

    interaction = {
        "id": interaction_id,
        "request": {
            "method": method.upper(),
            "url": _normalize_url(url),
            "headers": _normalize_headers(safe_req_headers),
        },
        "response": {
            "status": status,
            "headers": safe_resp_headers,
            "body_b64": base64.b64encode(safe_resp_body or b"").decode("ascii"),
        },
        "redaction_profile": cflow_redact.PROFILE_VERSION,
    }

    cass = _load_cassette()
    existing = {i["id"] for i in cass.get("interactions", [])}
    if interaction_id not in existing:
        cass.setdefault("interactions", []).append(interaction)
        _write_cassette(cass)

    return {"status": status, "headers": resp_headers, "body": resp_body}


def get(url: str, **kw):
    return request("GET", url, **kw)


def post(url: str, **kw):
    return request("POST", url, **kw)

"""
time_shim.py
Fixed-time shim for deterministic execution in the sandbox.
"""
import os
import time
import datetime as _dt

_FIXED = os.environ.get("COFLOW_FIXED_TIME")  # RFC3339: YYYY-MM-DDTHH:MM:SSZ


def _parse_fixed(s: str) -> float:
    d = _dt.datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=_dt.timezone.utc)
    return d.timestamp()


if _FIXED:
    _ts = _parse_fixed(_FIXED)
    _fixed_dt = _dt.datetime.fromtimestamp(_ts, tz=_dt.timezone.utc)
    _fixed_date = _fixed_dt.date()

    time.time = lambda: _ts

    class FixedDatetime(_dt.datetime):
        @classmethod
        def now(cls, tz=None):
            if tz is None:
                return _fixed_dt.replace(tzinfo=None)
            return _fixed_dt.astimezone(tz)

        @classmethod
        def utcnow(cls):
            return _fixed_dt.replace(tzinfo=None)

    class FixedDate(_dt.date):
        @classmethod
        def today(cls):
            return _fixed_date

    _dt.datetime = FixedDatetime
    _dt.date = FixedDate

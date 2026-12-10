"""Canonical JSON and private digests."""
from __future__ import annotations

import hashlib
import hmac
import json
from typing import Any


def canonical_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


def digest(value: Any) -> str:
    return hashlib.sha256(canonical_json(value).encode("utf-8")).hexdigest()


def keyed_digest(key: bytes, value: Any) -> str:
    """HMAC-SHA256 of canonical JSON. Used wherever the input contains private exact values, so a
    stored digest cannot be reversed by trying every possible value without the workspace key."""
    return hmac.new(key, canonical_json(value).encode("utf-8"), hashlib.sha256).hexdigest()

"""Sequential prefixed ID generation helpers."""

from __future__ import annotations

import re
from typing import Any


def next_prefixed_id(items: list[dict[str, Any]], prefix: str) -> str:
    """Generate the next sequential ID like `g1`, `b2`, `sch3`, `sec4`."""
    pattern = re.compile(rf"^{re.escape(prefix)}(\d+)$")
    highest = 0
    existing: set[str] = set()
    for item in items:
        raw_id = item.get("id")
        if isinstance(raw_id, str):
            existing.add(raw_id)
            match = pattern.match(raw_id)
            if match:
                highest = max(highest, int(match.group(1)))

    num = highest + 1
    while f"{prefix}{num}" in existing:
        num += 1
    return f"{prefix}{num}"

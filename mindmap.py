"""Shared interactive mind-map schema & validation helpers for Delta.

Used by both Bucket List items (sub-divisions + approach planning) and
Goal Notes / sub-sections (next-day & journey planning).
"""

from __future__ import annotations

import math
from typing import Any

VALID_NODE_COLORS: tuple[str, ...] = (
    "accent",
    "emerald",
    "gold",
    "crimson",
    "violet",
    "slate",
)
_MAX_NODES = 250


def default_mind_map(root_title: str) -> dict[str, Any]:
    """Create a minimal single-root mind-map centered at (0, 0)."""
    title = root_title.strip() if isinstance(root_title, str) and root_title.strip() else "Plan"
    return {
        "nodes": [
            {
                "id": "n1",
                "parent_id": None,
                "title": title,
                "note": "",
                "done": False,
                "color": "accent",
                "x": 0,
                "y": 0,
            }
        ]
    }


def _clamp_coord(value: Any, fallback: float = 0.0) -> float:
    try:
        num = float(value)
    except (TypeError, ValueError):
        return fallback
    if not math.isfinite(num):
        return fallback
    return round(max(-5000.0, min(5000.0, num)), 1)


def _has_cycle(parent_by_id: dict[str, str | None], node_id: str) -> bool:
    seen = set()
    cur: str | None = node_id
    while cur is not None:
        if cur in seen:
            return True
        seen.add(cur)
        cur = parent_by_id.get(cur)
    return False


def normalize_mind_map(raw: Any, root_title: str = "Plan") -> dict[str, Any]:
    """Validate and normalize a mind-map object, ensuring one clean root node."""
    if not isinstance(raw, dict):
        return default_mind_map(root_title)
    raw_nodes = raw.get("nodes")
    if not isinstance(raw_nodes, list) or len(raw_nodes) == 0:
        return default_mind_map(root_title)
    if len(raw_nodes) > _MAX_NODES:
        raise ValueError(f"Mind-map cannot contain more than {_MAX_NODES} nodes.")

    nodes: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for item in raw_nodes:
        if not isinstance(item, dict):
            continue
        raw_id = item.get("id")
        if not isinstance(raw_id, str) or not raw_id.strip():
            raise ValueError("Every mind-map node must have a non-empty string id.")
        nid = raw_id.strip()
        if nid in seen_ids:
            raise ValueError(f"Duplicate mind-map node id: {nid}")
        seen_ids.add(nid)

        raw_parent = item.get("parent_id")
        parent_id = (
            raw_parent.strip()
            if isinstance(raw_parent, str) and raw_parent.strip()
            else None
        )
        title = item.get("title")
        clean_title = title.strip() if isinstance(title, str) and title.strip() else "Untitled"
        note = item.get("note")
        clean_note = note.strip() if isinstance(note, str) else ""
        color = str(item.get("color") or "accent").strip().lower()
        if color not in VALID_NODE_COLORS:
            color = "accent"

        nodes.append(
            {
                "id": nid,
                "parent_id": parent_id,
                "title": clean_title[:160],
                "note": clean_note[:1000],
                "done": bool(item.get("done", False)),
                "color": color,
                "x": _clamp_coord(item.get("x"), 0.0),
                "y": _clamp_coord(item.get("y"), 0.0),
            }
        )

    if not nodes:
        return default_mind_map(root_title)

    # Guarantee exactly one root node and clean up invalid/cyclic parent links.
    roots = [n for n in nodes if n["parent_id"] is None or n["parent_id"] not in seen_ids]
    root = roots[0] if roots else nodes[0]
    root["parent_id"] = None

    for n in nodes:
        if n["id"] == root["id"]:
            continue
        if n["parent_id"] is None or n["parent_id"] not in seen_ids or n["parent_id"] == n["id"]:
            n["parent_id"] = root["id"]

    parent_map = {n["id"]: n["parent_id"] for n in nodes}
    for n in nodes:
        if n["id"] != root["id"] and _has_cycle(parent_map, n["id"]):
            n["parent_id"] = root["id"]
            parent_map[n["id"]] = root["id"]

    return {"nodes": nodes}


def sync_root_title(mind_map: dict[str, Any], title: str) -> dict[str, Any]:
    """Keep the mind-map's root node title aligned with its parent entity."""
    normalized = normalize_mind_map(mind_map, title)
    for node in normalized["nodes"]:
        if node.get("parent_id") is None:
            node["title"] = title.strip() if isinstance(title, str) and title.strip() else node["title"]
            break
    return normalized


def summarize_subdivisions(mind_map: dict[str, Any]) -> tuple[int, int]:
    """Return `(done_count, total_count)` for all non-root nodes in a map."""
    nodes = mind_map.get("nodes", []) if isinstance(mind_map, dict) else []
    subs = [n for n in nodes if isinstance(n, dict) and n.get("parent_id") is not None]
    done = sum(1 for n in subs if n.get("done"))
    return done, len(subs)

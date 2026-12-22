"""Bucket List & approach mind-map logic for Delta."""

from __future__ import annotations

import re
from typing import Any

from data_store import ensure_schema
from mindmap import (
    default_mind_map,
    normalize_mind_map,
    summarize_subdivisions,
    sync_root_title,
)
from validation import today_iso

_BUCKET_ID_RE = re.compile(r"^b(\d+)$")


def _generate_bucket_id(items: list[dict[str, Any]]) -> str:
    highest = 0
    existing = set()
    for item in items:
        bid = item.get("id")
        if isinstance(bid, str):
            existing.add(bid)
            match = _BUCKET_ID_RE.match(bid)
            if match:
                highest = max(highest, int(match.group(1)))
    num = highest + 1
    while f"b{num}" in existing:
        num += 1
    return f"b{num}"


def _find_item(data: dict[str, Any], item_id: str) -> dict[str, Any]:
    ensure_schema(data)
    for item in data["bucket_list"]:
        if item.get("id") == item_id:
            return item
    raise KeyError(f"Bucket list item not found: {item_id}")


def _enrich_item(item: dict[str, Any]) -> dict[str, Any]:
    mind_map = normalize_mind_map(item.get("mind_map"), item.get("title", "Plan"))
    sub_done, sub_total = summarize_subdivisions(mind_map)
    return {
        **item,
        "mind_map": mind_map,
        "sub_done_count": sub_done,
        "sub_total_count": sub_total,
    }


def list_bucket_items(
    data: dict[str, Any],
    *,
    status: str | None = None,
) -> list[dict[str, Any]]:
    """Return bucket list items optionally filtered by 'all', 'todo', or 'done'."""
    ensure_schema(data)
    mode = (status or "all").strip().lower()
    if mode not in ("all", "todo", "done"):
        raise ValueError("status must be one of: all, todo, done.")

    result = []
    for item in data["bucket_list"]:
        is_done = bool(item.get("done", False))
        if mode == "todo" and is_done:
            continue
        if mode == "done" and not is_done:
            continue
        result.append(_enrich_item(item))
    return result


def add_bucket_item(
    data: dict[str, Any],
    *,
    title: str,
    category: str = "",
    note: str = "",
    mind_map: dict[str, Any] | None = None,
    today: str | None = None,
) -> dict[str, Any]:
    ensure_schema(data)
    if not isinstance(title, str) or not title.strip():
        raise ValueError("Bucket list title is required.")

    clean_title = title.strip()
    clean_category = category.strip() if isinstance(category, str) else ""
    clean_note = note.strip() if isinstance(note, str) else ""
    created_at = today_iso() if today is None else today

    resolved_map = (
        sync_root_title(mind_map, clean_title)
        if mind_map is not None
        else default_mind_map(clean_title)
    )

    item: dict[str, Any] = {
        "id": _generate_bucket_id(data["bucket_list"]),
        "title": clean_title,
        "category": clean_category,
        "done": False,
        "note": clean_note,
        "created_at": created_at,
        "mind_map": resolved_map,
    }
    data["bucket_list"].append(item)
    return _enrich_item(item)


def update_bucket_item(
    data: dict[str, Any],
    item_id: str,
    updates: dict[str, Any],
) -> dict[str, Any]:
    item = _find_item(data, item_id)

    if "mind_map" in updates and updates["mind_map"] is not None:
        item["mind_map"] = normalize_mind_map(updates["mind_map"], item.get("title", "Plan"))

    if "title" in updates:
        raw_title = updates["title"]
        if not isinstance(raw_title, str) or not raw_title.strip():
            raise ValueError("Bucket list title is required.")
        item["title"] = raw_title.strip()
        item["mind_map"] = sync_root_title(item.get("mind_map"), item["title"])

    if "category" in updates:
        raw_cat = updates["category"]
        item["category"] = raw_cat.strip() if isinstance(raw_cat, str) else ""

    if "done" in updates:
        item["done"] = bool(updates["done"])

    if "note" in updates:
        raw_note = updates["note"]
        item["note"] = raw_note.strip() if isinstance(raw_note, str) else ""

    return _enrich_item(item)


def delete_bucket_item(data: dict[str, Any], item_id: str) -> None:
    ensure_schema(data)
    before = len(data["bucket_list"])
    data["bucket_list"] = [item for item in data["bucket_list"] if item.get("id") != item_id]
    if len(data["bucket_list"]) == before:
        raise KeyError(f"Bucket list item not found: {item_id}")

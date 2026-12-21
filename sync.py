"""Offline sync replay logic for Delta V1.

Allows an offline client (e.g., phone PWA away from Wi-Fi) to queue local
mutations and replay them cleanly onto the canonical `delta_data.json` once
reconnected, preserving the exact V1 schema without extra entity fields.
"""

from __future__ import annotations

from typing import Any

from goals import (
    add_goal,
    reset_goal_start_date,
    update_goal_deadline,
    update_goal_status,
)
from logs import get_log_by_date, validate_attendance_value
from validation import today_iso, validate_iso_date


def _resolve_id(raw_id: Any, id_map: dict[str, str]) -> str:
    if not isinstance(raw_id, str) or not raw_id.strip():
        raise ValueError("Goal ID must be a non-empty string.")
    cleaned = raw_id.strip()
    return id_map.get(cleaned, cleaned)


def _apply_offline_log_upsert(
    data: dict[str, Any],
    payload: dict[str, Any],
    id_map: dict[str, str],
    default_date: str,
) -> None:
    """Merge an offline daily check-in safely onto `data['daily_logs']`.

    Unlike online `POST /api/today`, offline replay accepts attendance keys for
    goals that existed when the user was offline (mapping temp IDs -> real IDs)
    and merges onto any existing record for that date without failing if another
    device added or paused a goal in the meantime.
    """
    raw_date = payload.get("date")
    resolved_date = (
        default_date
        if raw_date is None or (isinstance(raw_date, str) and not raw_date.strip())
        else validate_iso_date(raw_date, "date")
    )

    raw_attendance = payload.get("attendance") or {}
    if not isinstance(raw_attendance, dict):
        raise ValueError("attendance must be an object.")

    mapped_attendance: dict[str, str] = {}
    for raw_gid, raw_status in raw_attendance.items():
        real_gid = _resolve_id(raw_gid, id_map)
        mapped_attendance[real_gid] = validate_attendance_value(raw_status, real_gid)

    goods = payload.get("goods", "")
    bads = payload.get("bads", "")
    notes = payload.get("notes", "")
    clean_goods = goods.strip() if isinstance(goods, str) else ""
    clean_bads = bads.strip() if isinstance(bads, str) else ""
    clean_notes = notes.strip() if isinstance(notes, str) else ""

    existing = get_log_by_date(data, resolved_date)
    if existing is not None:
        merged = dict(existing.get("attendance", {}))
        merged.update(mapped_attendance)
        existing["attendance"] = merged
        existing["goods"] = clean_goods
        existing["bads"] = clean_bads
        existing["notes"] = clean_notes
        return

    data["daily_logs"].append(
        {
            "date": resolved_date,
            "attendance": mapped_attendance,
            "goods": clean_goods,
            "bads": clean_bads,
            "notes": clean_notes,
        }
    )


def apply_operations(
    data: dict[str, Any],
    operations: list[dict[str, Any]],
    *,
    today: str | None = None,
) -> dict[str, Any]:
    """Replay an ordered list of offline client operations onto `data`.

    Supported operation types:
      - `add_goal` (optional `temp_id` remapped to the assigned sequential ID)
      - `update_status` (`goal_id`, `status`)
      - `update_deadline` (`goal_id`, `deadline`)
      - `reset_start` (`goal_id`, optional `date`)
      - `upsert_log` (`date`, `attendance`, `goods`, `bads`, `notes`)
    """
    if not isinstance(operations, list):
        raise ValueError("operations must be a list.")

    fallback_today = today_iso() if today is None else validate_iso_date(today, "today")
    id_map: dict[str, str] = {}
    applied = 0

    for idx, op in enumerate(operations):
        if not isinstance(op, dict):
            raise ValueError(f"Operation at index {idx} must be an object.")
        op_type = op.get("type")
        payload = op.get("payload")
        if not isinstance(payload, dict):
            raise ValueError(f"Operation '{op_type}' at index {idx} requires a payload object.")

        if op_type == "add_goal":
            goal = add_goal(
                data,
                title=payload.get("title", ""),
                start_date=payload.get("start_date"),
                deadline=payload.get("deadline"),
                status=payload.get("status", "active"),
                today=fallback_today,
            )
            temp_id = op.get("temp_id") or payload.get("temp_id")
            if isinstance(temp_id, str) and temp_id.strip():
                id_map[temp_id.strip()] = goal["id"]

        elif op_type == "update_status":
            goal_id = _resolve_id(payload.get("goal_id"), id_map)
            update_goal_status(data, goal_id, payload.get("status", ""))

        elif op_type == "update_deadline":
            goal_id = _resolve_id(payload.get("goal_id"), id_map)
            update_goal_deadline(data, goal_id, payload.get("deadline"))

        elif op_type == "reset_start":
            goal_id = _resolve_id(payload.get("goal_id"), id_map)
            reset_date = payload.get("date") or fallback_today
            reset_goal_start_date(data, goal_id, today=reset_date)

        elif op_type == "upsert_log":
            _apply_offline_log_upsert(data, payload, id_map, fallback_today)

        else:
            raise ValueError(f"Unsupported sync operation type: {op_type}")

        applied += 1

    return {
        "applied_count": applied,
        "id_map": id_map,
    }

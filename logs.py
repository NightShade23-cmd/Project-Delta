"""Daily check-in and history log logic for Delta V1.

Pure operations over the loaded `data` dictionary. Enforces unique dates
in `daily_logs` and resolves attendance goal IDs back to goal titles.
"""

from __future__ import annotations

from typing import Any

from goals import get_active_goals
from validation import today_iso, validate_iso_date

VALID_ATTENDANCE: tuple[str, ...] = ("present", "missed")


def validate_attendance_value(value: str, goal_id: str) -> str:
    """Ensure attendance value is 'present' or 'missed'."""
    if not isinstance(value, str):
        raise ValueError(f"Attendance for '{goal_id}' must be 'present' or 'missed'.")
    cleaned = value.strip().lower()
    if cleaned not in VALID_ATTENDANCE:
        raise ValueError(
            f"Attendance for '{goal_id}' must be 'present' or 'missed', got '{value}'."
        )
    return cleaned


def _normalize_text(value: Any, field_name: str) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a string.")
    return value.strip()


def get_log_by_date(data: dict[str, Any], log_date: str) -> dict[str, Any] | None:
    """Return the existing daily log matching `log_date`, or None."""
    target = validate_iso_date(log_date, "date")
    for entry in data["daily_logs"]:
        if entry.get("date") == target:
            return entry
    return None


def upsert_daily_log(
    data: dict[str, Any],
    *,
    attendance: dict[str, str] | None = None,
    goods: str = "",
    bads: str = "",
    notes: str = "",
    log_date: str | None = None,
) -> tuple[dict[str, Any], bool]:
    """Create a daily log for `log_date` or update the existing record in-place.

    Attendance entries are accepted only for currently active goals. If updating
    an existing log that already recorded attendance for a goal that has since
    been paused or completed, that historical key is preserved.

    Returns `(log_entry, created)` where `created` is True for a new record and
    False when an existing record for the date was overwritten in-place.
    """
    resolved_date = today_iso() if log_date is None else validate_iso_date(log_date, "date")
    submitted_attendance = {} if attendance is None else attendance
    if not isinstance(submitted_attendance, dict):
        raise ValueError("attendance must be an object mapping goal IDs to present/missed.")

    active_goals = get_active_goals(data)
    active_ids = {g["id"] for g in active_goals}

    validated_active: dict[str, str] = {}
    for goal in active_goals:
        gid = goal["id"]
        if gid not in submitted_attendance:
            raise ValueError(
                f"Please mark attendance (present or missed) for active goal: {goal['title']}."
            )
        validated_active[gid] = validate_attendance_value(submitted_attendance[gid], gid)

    unexpected_ids = [gid for gid in submitted_attendance if gid not in active_ids]
    if unexpected_ids:
        joined = ", ".join(unexpected_ids)
        raise ValueError(
            f"Attendance can only be submitted for active goals (invalid: {joined})."
        )

    clean_goods = _normalize_text(goods, "goods")
    clean_bads = _normalize_text(bads, "bads")
    clean_notes = _normalize_text(notes, "notes")

    existing = get_log_by_date(data, resolved_date)
    if existing is not None:
        # Preserve any earlier records for goals that are no longer active,
        # while overwriting every currently active goal's attendance in-place.
        merged_attendance = {
            gid: status
            for gid, status in existing.get("attendance", {}).items()
            if gid not in active_ids
        }
        merged_attendance.update(validated_active)
        existing["attendance"] = merged_attendance
        existing["goods"] = clean_goods
        existing["bads"] = clean_bads
        existing["notes"] = clean_notes
        return existing, False

    new_entry: dict[str, Any] = {
        "date": resolved_date,
        "attendance": validated_active,
        "goods": clean_goods,
        "bads": clean_bads,
        "notes": clean_notes,
    }
    data["daily_logs"].append(new_entry)
    return new_entry, True


def summarize_attendance(attendance: dict[str, str]) -> dict[str, Any]:
    """Compute present/total counts and display label (e.g., '3/4 Present')."""
    total = len(attendance)
    present = sum(1 for status in attendance.values() if status == "present")
    return {
        "present": present,
        "total": total,
        "label": f"{present}/{total} Present",
    }


def resolve_attendance_entries(
    attendance: dict[str, str],
    goals_by_id: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Resolve goal IDs in a log's attendance map to display entries with titles."""
    entries: list[dict[str, Any]] = []
    for goal_id, status in attendance.items():
        goal = goals_by_id.get(goal_id)
        title = goal["title"] if goal is not None else goal_id
        status_label = "Present" if status == "present" else "Missed"
        entries.append(
            {
                "goal_id": goal_id,
                "title": title,
                "status": status,
                "status_label": status_label,
                "display": f"{title}: {status_label}",
                "goal_found": goal is not None,
            }
        )
    return entries


def get_history_logs(
    data: dict[str, Any],
    *,
    filter_date: str | None = None,
    filter_goal_id: str | None = None,
) -> list[dict[str, Any]]:
    """Return logs in reverse-chronological order with resolved goal titles."""
    target_date = (
        None
        if filter_date is None or not str(filter_date).strip()
        else validate_iso_date(str(filter_date), "date")
    )
    target_goal_id = (
        None
        if filter_goal_id is None or not str(filter_goal_id).strip()
        else str(filter_goal_id).strip()
    )

    goals_by_id = {g["id"]: g for g in data["goals"]}
    sorted_logs = sorted(
        data["daily_logs"],
        key=lambda entry: entry.get("date", ""),
        reverse=True,
    )

    result: list[dict[str, Any]] = []
    for entry in sorted_logs:
        if target_date is not None and entry.get("date") != target_date:
            continue
        attendance = entry.get("attendance", {})
        if target_goal_id is not None and target_goal_id not in attendance:
            continue

        result.append(
            {
                "date": entry.get("date", ""),
                "attendance": dict(attendance),
                "attendance_summary": summarize_attendance(attendance),
                "attendance_entries": resolve_attendance_entries(attendance, goals_by_id),
                "goods": entry.get("goods", ""),
                "bads": entry.get("bads", ""),
                "notes": entry.get("notes", ""),
            }
        )
    return result

"""Time recording and aggregation logic for Delta V2.

Tracks time invested per goal/skill on daily, weekly (Mon-Sun ISO week),
monthly, and overall horizons.
"""

from __future__ import annotations

import datetime
import re
from typing import Any

from data_store import ensure_schema
from goals import find_goal
from validation import today_iso, validate_iso_date

_TIME_ID_RE = re.compile(r"^t(\d+)$")


def _now_iso() -> str:
    return datetime.datetime.now().replace(microsecond=0).isoformat()


def _generate_time_id(time_logs: list[dict[str, Any]]) -> str:
    highest = 0
    existing = set()
    for item in time_logs:
        tid = item.get("id")
        if isinstance(tid, str):
            existing.add(tid)
            match = _TIME_ID_RE.match(tid)
            if match:
                highest = max(highest, int(match.group(1)))
    num = highest + 1
    while f"t{num}" in existing:
        num += 1
    return f"t{num}"


def format_duration(minutes: int) -> str:
    """Format integer minutes into a concise label (e.g., '1h 25m', '45m')."""
    total = max(0, int(minutes))
    hours, rem = divmod(total, 60)
    if hours == 0:
        return f"{rem}m"
    if rem == 0:
        return f"{hours}h"
    return f"{hours}h {rem}m"


def add_time_log(
    data: dict[str, Any],
    *,
    goal_id: str,
    duration_minutes: int | float,
    log_date: str | None = None,
    note: str = "",
    today: str | None = None,
) -> dict[str, Any]:
    ensure_schema(data)
    find_goal(data, goal_id)

    try:
        minutes = int(round(float(duration_minutes)))
    except (TypeError, ValueError) as exc:
        raise ValueError("duration_minutes must be a positive number.") from exc
    if minutes <= 0 or minutes > 1440:
        raise ValueError("duration_minutes must be between 1 and 1440 minutes (24 hours).")

    default_date = today_iso() if today is None else validate_iso_date(today, "today")
    resolved_date = (
        default_date
        if log_date is None or (isinstance(log_date, str) and not log_date.strip())
        else validate_iso_date(log_date, "date")
    )

    entry = {
        "id": _generate_time_id(data["time_logs"]),
        "goal_id": goal_id,
        "date": resolved_date,
        "duration_minutes": minutes,
        "note": note.strip() if isinstance(note, str) else "",
        "created_at": _now_iso(),
    }
    data["time_logs"].append(entry)
    return entry


def delete_time_log(data: dict[str, Any], time_log_id: str) -> None:
    ensure_schema(data)
    before = len(data["time_logs"])
    data["time_logs"] = [t for t in data["time_logs"] if t.get("id") != time_log_id]
    if len(data["time_logs"]) == before:
        raise KeyError(f"Time entry not found: {time_log_id}")


def list_time_logs(
    data: dict[str, Any],
    *,
    goal_id: str | None = None,
    filter_date: str | None = None,
) -> list[dict[str, Any]]:
    ensure_schema(data)
    goals_by_id = {g["id"]: g["title"] for g in data["goals"]}
    target_date = (
        validate_iso_date(filter_date, "date")
        if filter_date and str(filter_date).strip()
        else None
    )
    target_goal = goal_id.strip() if goal_id and str(goal_id).strip() else None

    sorted_logs = sorted(
        data["time_logs"],
        key=lambda t: (t.get("date", ""), t.get("created_at", ""), t.get("id", "")),
        reverse=True,
    )
    result = []
    for entry in sorted_logs:
        if target_goal and entry.get("goal_id") != target_goal:
            continue
        if target_date and entry.get("date") != target_date:
            continue
        mins = int(entry.get("duration_minutes", 0))
        gid = entry.get("goal_id", "")
        result.append(
            {
                **entry,
                "goal_title": goals_by_id.get(gid, gid),
                "duration_label": format_duration(mins),
            }
        )
    return result


def get_time_summary(
    data: dict[str, Any],
    *,
    today: str | None = None,
    goal_id: str | None = None,
) -> dict[str, Any]:
    """Compute daily, weekly (Mon-Sun), monthly, and overall time totals."""
    ensure_schema(data)
    resolved_today = today_iso() if today is None else validate_iso_date(today, "today")
    today_date = datetime.date.fromisoformat(resolved_today)
    week_start = today_date - datetime.timedelta(days=today_date.weekday())
    week_end = week_start + datetime.timedelta(days=6)
    month_prefix = resolved_today[:7]
    target_goal = goal_id.strip() if goal_id and str(goal_id).strip() else None

    daily = weekly = monthly = overall = 0
    by_goal: dict[str, dict[str, int]] = {}
    goals_by_id = {g["id"]: g["title"] for g in data["goals"]}

    for entry in data["time_logs"]:
        gid = entry.get("goal_id", "")
        if target_goal and gid != target_goal:
            continue
        raw_date = entry.get("date", "")
        mins = int(entry.get("duration_minutes", 0))
        try:
            entry_date = datetime.date.fromisoformat(raw_date)
        except ValueError:
            continue

        bucket = by_goal.setdefault(
            gid,
            {"daily": 0, "weekly": 0, "monthly": 0, "overall": 0},
        )
        overall += mins
        bucket["overall"] += mins
        if raw_date == resolved_today:
            daily += mins
            bucket["daily"] += mins
        if week_start <= entry_date <= week_end:
            weekly += mins
            bucket["weekly"] += mins
        if raw_date.startswith(month_prefix):
            monthly += mins
            bucket["monthly"] += mins

    per_goal = []
    for gid, totals in by_goal.items():
        per_goal.append(
            {
                "goal_id": gid,
                "goal_title": goals_by_id.get(gid, gid),
                "daily_minutes": totals["daily"],
                "daily_label": format_duration(totals["daily"]),
                "weekly_minutes": totals["weekly"],
                "weekly_label": format_duration(totals["weekly"]),
                "monthly_minutes": totals["monthly"],
                "monthly_label": format_duration(totals["monthly"]),
                "overall_minutes": totals["overall"],
                "overall_label": format_duration(totals["overall"]),
            }
        )
    per_goal.sort(key=lambda item: item["overall_minutes"], reverse=True)

    return {
        "today": resolved_today,
        "week_start": week_start.isoformat(),
        "week_end": week_end.isoformat(),
        "month": month_prefix,
        "totals": {
            "daily_minutes": daily,
            "daily_label": format_duration(daily),
            "weekly_minutes": weekly,
            "weekly_label": format_duration(weekly),
            "monthly_minutes": monthly,
            "monthly_label": format_duration(monthly),
            "overall_minutes": overall,
            "overall_label": format_duration(overall),
        },
        "by_goal": per_goal,
    }

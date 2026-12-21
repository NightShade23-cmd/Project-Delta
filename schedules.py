"""Daily schedule & reminder management for Delta V2.

Includes RFC 5545 `.ics` calendar export with weekly recurrence and VALARM
triggers so users can import reminders straight into phone/PC calendar apps.
"""

from __future__ import annotations

import datetime
import re
from typing import Any

from data_store import ensure_schema
from goals import find_goal

VALID_DAYS: tuple[str, ...] = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")
_ICS_DAY_MAP = {
    "mon": "MO",
    "tue": "TU",
    "wed": "WE",
    "thu": "TH",
    "fri": "FR",
    "sat": "SA",
    "sun": "SU",
}
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")
_SCH_ID_RE = re.compile(r"^sch(\d+)$")


def _generate_schedule_id(schedules: list[dict[str, Any]]) -> str:
    highest = 0
    existing = set()
    for item in schedules:
        sid = item.get("id")
        if isinstance(sid, str):
            existing.add(sid)
            match = _SCH_ID_RE.match(sid)
            if match:
                highest = max(highest, int(match.group(1)))
    num = highest + 1
    while f"sch{num}" in existing:
        num += 1
    return f"sch{num}"


def validate_time_hhmm(value: str) -> str:
    if not isinstance(value, str) or not _TIME_RE.match(value.strip()):
        raise ValueError("time must use 24-hour HH:MM format (e.g., 08:30 or 19:00).")
    return value.strip()


def validate_days(days: Any) -> list[str]:
    if not isinstance(days, list) or len(days) == 0:
        raise ValueError("Select at least one day of the week.")
    normalized = []
    seen = set()
    for day in days:
        if not isinstance(day, str):
            raise ValueError("days must contain weekday abbreviations (mon..sun).")
        cleaned = day.strip().lower()
        if cleaned not in VALID_DAYS:
            raise ValueError(f"Invalid weekday: {day}")
        if cleaned not in seen:
            seen.add(cleaned)
            normalized.append(cleaned)
    return sorted(normalized, key=lambda d: VALID_DAYS.index(d))


def _find_schedule(data: dict[str, Any], schedule_id: str) -> dict[str, Any]:
    ensure_schema(data)
    for item in data["schedules"]:
        if item.get("id") == schedule_id:
            return item
    raise KeyError(f"Schedule not found: {schedule_id}")


def list_schedules(data: dict[str, Any]) -> list[dict[str, Any]]:
    """Return all schedules sorted by time of day, enriched with goal titles."""
    ensure_schema(data)
    goals_by_id = {g["id"]: g["title"] for g in data["goals"]}
    items = sorted(data["schedules"], key=lambda s: (s.get("time", ""), s.get("title", "")))
    result = []
    for item in items:
        gid = item.get("goal_id")
        result.append(
            {
                **item,
                "goal_title": goals_by_id.get(gid) if gid else None,
            }
        )
    return result


def add_schedule(
    data: dict[str, Any],
    *,
    title: str,
    time: str,
    days: list[str],
    goal_id: str | None = None,
    reminder_enabled: bool = True,
    notes: str = "",
) -> dict[str, Any]:
    ensure_schema(data)
    if not isinstance(title, str) or not title.strip():
        raise ValueError("Schedule title is required.")
    clean_time = validate_time_hhmm(time)
    clean_days = validate_days(days)
    clean_goal_id = (
        goal_id.strip()
        if isinstance(goal_id, str) and goal_id.strip()
        else None
    )
    if clean_goal_id is not None:
        find_goal(data, clean_goal_id)

    item = {
        "id": _generate_schedule_id(data["schedules"]),
        "title": title.strip(),
        "goal_id": clean_goal_id,
        "time": clean_time,
        "days": clean_days,
        "reminder_enabled": bool(reminder_enabled),
        "notes": notes.strip() if isinstance(notes, str) else "",
    }
    data["schedules"].append(item)
    return item


def update_schedule(
    data: dict[str, Any],
    schedule_id: str,
    updates: dict[str, Any],
) -> dict[str, Any]:
    item = _find_schedule(data, schedule_id)
    if "title" in updates:
        title = updates["title"]
        if not isinstance(title, str) or not title.strip():
            raise ValueError("Schedule title is required.")
        item["title"] = title.strip()
    if "time" in updates:
        item["time"] = validate_time_hhmm(updates["time"])
    if "days" in updates:
        item["days"] = validate_days(updates["days"])
    if "goal_id" in updates:
        raw_gid = updates["goal_id"]
        clean_gid = raw_gid.strip() if isinstance(raw_gid, str) and raw_gid.strip() else None
        if clean_gid is not None:
            find_goal(data, clean_gid)
        item["goal_id"] = clean_gid
    if "reminder_enabled" in updates:
        item["reminder_enabled"] = bool(updates["reminder_enabled"])
    if "notes" in updates:
        item["notes"] = updates["notes"].strip() if isinstance(updates["notes"], str) else ""
    return item


def delete_schedule(data: dict[str, Any], schedule_id: str) -> None:
    ensure_schema(data)
    before = len(data["schedules"])
    data["schedules"] = [s for s in data["schedules"] if s.get("id") != schedule_id]
    if len(data["schedules"]) == before:
        raise KeyError(f"Schedule not found: {schedule_id}")


def _ics_escape(value: str) -> str:
    return (
        value.replace("\\", "\\\\")
        .replace(";", "\\;")
        .replace(",", "\\,")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
    )


def export_schedules_ics(data: dict[str, Any], *, reference_date: str | None = None) -> str:
    """Export enabled schedules as an RFC 5545 `.ics` file with alarms."""
    ensure_schema(data)
    base_date = (
        datetime.date.fromisoformat(reference_date)
        if reference_date
        else datetime.date.today()
    )
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    goals_by_id = {g["id"]: g["title"] for g in data["goals"]}

    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Delta//Daily Schedule V2//EN",
        "CALSCALE:GREGORIAN",
    ]

    for item in list_schedules(data):
        if not item.get("reminder_enabled", True):
            continue
        hour, minute = (int(part) for part in item["time"].split(":"))
        start_dt = datetime.datetime(base_date.year, base_date.month, base_date.day, hour, minute)
        end_dt = start_dt + datetime.timedelta(minutes=30)
        byday = ",".join(_ICS_DAY_MAP[d] for d in item["days"] if d in _ICS_DAY_MAP)
        goal_title = goals_by_id.get(item.get("goal_id")) if item.get("goal_id") else None
        summary = item["title"] if not goal_title else f"{item['title']} ({goal_title})"
        description = item.get("notes") or "Delta daily reminder"

        lines.extend(
            [
                "BEGIN:VEVENT",
                f"UID:{item['id']}@delta.local",
                f"DTSTAMP:{stamp}",
                f"DTSTART:{start_dt.strftime('%Y%m%dT%H%M%S')}",
                f"DTEND:{end_dt.strftime('%Y%m%dT%H%M%S')}",
                f"RRULE:FREQ=WEEKLY;BYDAY={byday}",
                f"SUMMARY:{_ics_escape(summary)}",
                f"DESCRIPTION:{_ics_escape(description)}",
                "BEGIN:VALARM",
                "ACTION:DISPLAY",
                f"DESCRIPTION:{_ics_escape(summary)}",
                "TRIGGER:PT0M",
                "END:VALARM",
                "END:VEVENT",
            ]
        )

    lines.append("END:VCALENDAR")
    return "\r\n".join(lines) + "\r\n"

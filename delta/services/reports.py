"""Weekly & monthly progress report builders for Delta.

Produces chart-ready attendance and time-tracking series for inline SVG graphs.
"""

from __future__ import annotations

import calendar
import datetime
import re
from typing import Any

from delta.core.data_store import ensure_schema
from delta.services.time_tracking import format_duration
from delta.utils.validation import today_iso, validate_iso_date

_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


def _rate_pct(present: int, total: int) -> int:
    return int(round((present / total) * 100)) if total > 0 else 0


def _build_period_report(
    data: dict[str, Any],
    *,
    period: str,
    label: str,
    start_date: datetime.date,
    end_date: datetime.date,
    prev_ref: str,
    next_ref: str,
) -> dict[str, Any]:
    ensure_schema(data)
    goals_by_id = {g["id"]: g for g in data["goals"]}
    logs_by_date = {entry.get("date"): entry for entry in data["daily_logs"]}

    time_by_date: dict[str, int] = {}
    time_by_goal: dict[str, int] = {}
    for entry in data["time_logs"]:
        raw_date = entry.get("date", "")
        try:
            d = datetime.date.fromisoformat(raw_date)
        except ValueError:
            continue
        if start_date <= d <= end_date:
            mins = int(entry.get("duration_minutes", 0))
            time_by_date[raw_date] = time_by_date.get(raw_date, 0) + mins
            gid = entry.get("goal_id", "")
            time_by_goal[gid] = time_by_goal.get(gid, 0) + mins

    daily_series: list[dict[str, Any]] = []
    goal_stats: dict[str, dict[str, int]] = {}
    total_present = 0
    total_missed = 0
    total_minutes = 0
    active_days = 0

    current = start_date
    while current <= end_date:
        iso = current.isoformat()
        log = logs_by_date.get(iso)
        attendance = log.get("attendance", {}) if log else {}
        present = sum(1 for v in attendance.values() if v == "present")
        missed = sum(1 for v in attendance.values() if v == "missed")
        day_minutes = time_by_date.get(iso, 0)

        for gid, status in attendance.items():
            stat = goal_stats.setdefault(gid, {"present": 0, "missed": 0})
            if status == "present":
                stat["present"] += 1
            elif status == "missed":
                stat["missed"] += 1

        if log is not None or day_minutes > 0:
            active_days += 1
        total_present += present
        total_missed += missed
        total_minutes += day_minutes

        short_label = (
            current.strftime("%a %d")
            if period == "weekly"
            else str(current.day)
        )
        daily_series.append(
            {
                "date": iso,
                "label": short_label,
                "present": present,
                "missed": missed,
                "total": present + missed,
                "attendance_rate": _rate_pct(present, present + missed),
                "minutes": day_minutes,
                "duration_label": format_duration(day_minutes),
            }
        )
        current += datetime.timedelta(days=1)

    all_goal_ids = set(goal_stats.keys()) | set(time_by_goal.keys())
    per_goal: list[dict[str, Any]] = []
    for gid in all_goal_ids:
        goal = goals_by_id.get(gid)
        stat = goal_stats.get(gid, {"present": 0, "missed": 0})
        p = stat["present"]
        m = stat["missed"]
        mins = time_by_goal.get(gid, 0)
        per_goal.append(
            {
                "goal_id": gid,
                "goal_title": goal["title"] if goal else gid,
                "present": p,
                "missed": m,
                "total": p + m,
                "attendance_rate": _rate_pct(p, p + m),
                "minutes": mins,
                "duration_label": format_duration(mins),
            }
        )
    per_goal.sort(key=lambda item: (item["attendance_rate"], item["minutes"]), reverse=True)

    total_checks = total_present + total_missed
    return {
        "period": period,
        "label": label,
        "start_date": start_date.isoformat(),
        "end_date": end_date.isoformat(),
        "prev_ref": prev_ref,
        "next_ref": next_ref,
        "summary": {
            "present": total_present,
            "missed": total_missed,
            "total_checks": total_checks,
            "attendance_rate": _rate_pct(total_present, total_checks),
            "total_minutes": total_minutes,
            "total_duration_label": format_duration(total_minutes),
            "active_days": active_days,
            "total_days": (end_date - start_date).days + 1,
        },
        "daily": daily_series,
        "by_goal": per_goal,
    }


def build_weekly_report(
    data: dict[str, Any],
    *,
    reference_date: str | None = None,
) -> dict[str, Any]:
    """Build a Mon-Sun weekly progress report containing `reference_date`."""
    resolved = today_iso() if reference_date is None else validate_iso_date(reference_date, "date")
    ref = datetime.date.fromisoformat(resolved)
    start = ref - datetime.timedelta(days=ref.weekday())
    end = start + datetime.timedelta(days=6)
    label = f"{start.strftime('%b %d')} – {end.strftime('%b %d, %Y')}"
    return _build_period_report(
        data,
        period="weekly",
        label=label,
        start_date=start,
        end_date=end,
        prev_ref=(start - datetime.timedelta(days=7)).isoformat(),
        next_ref=(start + datetime.timedelta(days=7)).isoformat(),
    )


def build_monthly_report(
    data: dict[str, Any],
    *,
    month: str | None = None,
) -> dict[str, Any]:
    """Build a calendar-month progress report for `YYYY-MM`."""
    resolved_month = today_iso()[:7] if month is None else month.strip()
    if not _MONTH_RE.match(resolved_month):
        raise ValueError("month must use YYYY-MM format.")
    year, month_num = (int(part) for part in resolved_month.split("-"))
    last_day = calendar.monthrange(year, month_num)[1]
    start = datetime.date(year, month_num, 1)
    end = datetime.date(year, month_num, last_day)

    prev_year, prev_month = (year - 1, 12) if month_num == 1 else (year, month_num - 1)
    next_year, next_month = (year + 1, 1) if month_num == 12 else (year, month_num + 1)

    return _build_period_report(
        data,
        period="monthly",
        label=start.strftime("%B %Y"),
        start_date=start,
        end_date=end,
        prev_ref=f"{prev_year:04d}-{prev_month:02d}",
        next_ref=f"{next_year:04d}-{next_month:02d}",
    )

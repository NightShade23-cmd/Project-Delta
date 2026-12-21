"""Goal management logic for Delta V1.

Pure operations over the loaded `data` dictionary so V2 features
(extra fields, streaks, analytics) can build cleanly on top of this module.
"""

from __future__ import annotations

import re
from typing import Any

from validation import normalize_optional_date, today_iso, validate_iso_date

VALID_STATUSES: tuple[str, ...] = ("active", "completed", "paused")
_SEQUENTIAL_ID_RE = re.compile(r"^g(\d+)$")


def validate_status(status: str) -> str:
    """Ensure goal status is one of active, completed, or paused."""
    if not isinstance(status, str):
        raise ValueError("status must be a string.")
    cleaned = status.strip().lower()
    if cleaned not in VALID_STATUSES:
        allowed = ", ".join(VALID_STATUSES)
        raise ValueError(f"status must be one of: {allowed}.")
    return cleaned


def generate_goal_id(goals: list[dict[str, Any]]) -> str:
    """Generate the next sequential goal identifier (g1, g2, g3, ...)."""
    highest = 0
    existing_ids = set()
    for goal in goals:
        goal_id = goal.get("id")
        if isinstance(goal_id, str):
            existing_ids.add(goal_id)
            match = _SEQUENTIAL_ID_RE.match(goal_id)
            if match:
                highest = max(highest, int(match.group(1)))

    candidate_num = highest + 1
    while f"g{candidate_num}" in existing_ids:
        candidate_num += 1
    return f"g{candidate_num}"


def list_goals(data: dict[str, Any], status: str | None = None) -> list[dict[str, Any]]:
    """Return goals, optionally filtered by status."""
    goals = data["goals"]
    if status is None or status.strip().lower() == "all":
        return list(goals)
    normalized = validate_status(status)
    return [g for g in goals if g.get("status") == normalized]


def get_active_goals(data: dict[str, Any]) -> list[dict[str, Any]]:
    """Return exclusively goals whose status is 'active'."""
    return [g for g in data["goals"] if g.get("status") == "active"]


def find_goal(data: dict[str, Any], goal_id: str) -> dict[str, Any]:
    """Locate a goal by ID or raise KeyError."""
    for goal in data["goals"]:
        if goal.get("id") == goal_id:
            return goal
    raise KeyError(f"Goal not found: {goal_id}")


def add_goal(
    data: dict[str, Any],
    *,
    title: str,
    start_date: str | None = None,
    deadline: str | None = None,
    status: str = "active",
    today: str | None = None,
) -> dict[str, Any]:
    """Create and append a new goal entity, returning it."""
    if not isinstance(title, str) or not title.strip():
        raise ValueError("title is required.")

    default_start = today_iso() if today is None else validate_iso_date(today, "today")
    resolved_start = (
        default_start
        if start_date is None or (isinstance(start_date, str) and not start_date.strip())
        else validate_iso_date(start_date, "start_date")
    )
    resolved_deadline = normalize_optional_date(deadline, "deadline")
    resolved_status = validate_status(status)

    goal: dict[str, Any] = {
        "id": generate_goal_id(data["goals"]),
        "title": title.strip(),
        "start_date": resolved_start,
        "deadline": resolved_deadline,
        "status": resolved_status,
    }
    data["goals"].append(goal)
    return goal


def update_goal_status(
    data: dict[str, Any],
    goal_id: str,
    status: str,
) -> dict[str, Any]:
    """Mutate a goal's status flag (active, completed, paused)."""
    goal = find_goal(data, goal_id)
    goal["status"] = validate_status(status)
    return goal


def update_goal_deadline(
    data: dict[str, Any],
    goal_id: str,
    deadline: str | None,
) -> dict[str, Any]:
    """Update or clear (set to null) a goal's optional deadline."""
    goal = find_goal(data, goal_id)
    goal["deadline"] = normalize_optional_date(deadline, "deadline")
    return goal


def reset_goal_start_date(
    data: dict[str, Any],
    goal_id: str,
    today: str | None = None,
) -> dict[str, Any]:
    """Log a 'new start' by setting start_date to today without dropping history."""
    goal = find_goal(data, goal_id)
    new_start = today_iso() if today is None else validate_iso_date(today, "today")
    goal["start_date"] = new_start
    return goal

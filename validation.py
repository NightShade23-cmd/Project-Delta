"""Shared date validation helpers for Delta V1."""

from __future__ import annotations

import datetime
import re

ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def today_iso() -> str:
    """Return the current local system date formatted as YYYY-MM-DD."""
    return datetime.date.today().isoformat()


def validate_iso_date(value: str, field_name: str = "date") -> str:
    """Validate that `value` is a real calendar date formatted as YYYY-MM-DD."""
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a YYYY-MM-DD string.")
    cleaned = value.strip()
    if not ISO_DATE_RE.match(cleaned):
        raise ValueError(f"{field_name} must use YYYY-MM-DD format.")
    try:
        datetime.date.fromisoformat(cleaned)
    except ValueError as exc:
        raise ValueError(f"{field_name} is not a valid calendar date: {cleaned}") from exc
    return cleaned


def normalize_optional_date(value: str | None, field_name: str = "deadline") -> str | None:
    """Return a validated YYYY-MM-DD string, or None when empty/null."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field_name} must be a YYYY-MM-DD string or null.")
    cleaned = value.strip()
    if cleaned == "":
        return None
    return validate_iso_date(cleaned, field_name)

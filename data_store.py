"""Persistence layer for Delta V1/V2.

Handles loading and atomically saving application state to JSON files
with UTF-8 encoding and 2-space indentation, keeping backward compatibility
with V1 `delta_data.json` files.
"""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any

DEFAULT_DATA_FILE = Path(__file__).resolve().parent / "delta_data.json"


def default_data() -> dict[str, Any]:
    """Return a fresh copy of the default empty Delta state."""
    return {
        "goals": [],
        "daily_logs": [],
        "goal_notes": {},
        "schedules": [],
        "time_logs": [],
        "bucket_list": [],
    }


def _resolve_path(path: str | Path | None) -> Path:
    return Path(path) if path is not None else DEFAULT_DATA_FILE


def ensure_schema(data: dict[str, Any]) -> dict[str, Any]:
    """Ensure optional V2/V3 top-level sections exist without altering V1 records."""
    if not isinstance(data.get("goal_notes"), dict):
        data["goal_notes"] = {}
    if not isinstance(data.get("schedules"), list):
        data["schedules"] = []
    if not isinstance(data.get("time_logs"), list):
        data["time_logs"] = []
    if not isinstance(data.get("bucket_list"), list):
        data["bucket_list"] = []
    return data


def _validate_structure(data: Any, target: Path) -> dict[str, Any]:
    if not isinstance(data, dict):
        raise ValueError(f"{target.name} must contain a top-level JSON object.")
    if not isinstance(data.get("goals"), list):
        raise ValueError(f"{target.name} must contain a 'goals' list.")
    if not isinstance(data.get("daily_logs"), list):
        raise ValueError(f"{target.name} must contain a 'daily_logs' list.")
    return ensure_schema(data)


def load_data(path: str | Path | None = None) -> dict[str, Any]:
    """Load Delta data from `delta_data.json` (or a per-user JSON file).

    If the file does not exist, initialize it with the default base state
    using an atomic write and return it.
    """
    target = _resolve_path(path)
    if not target.exists():
        initial = default_data()
        save_data(initial, target)
        return initial

    try:
        raw = target.read_text(encoding="utf-8")
    except OSError as exc:
        raise OSError(f"Failed to read {target}: {exc}") from exc

    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError(f"Invalid JSON in {target.name}: {exc}") from exc

    return _validate_structure(parsed, target)


def save_data(data: dict[str, Any], path: str | Path | None = None) -> Path:
    """Atomically write Delta data (UTF-8, 2-space indent)."""
    target = _resolve_path(path)
    _validate_structure(data, target)

    target.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(data, indent=2, ensure_ascii=False) + "\n"

    fd, tmp_name = tempfile.mkstemp(
        dir=str(target.parent),
        prefix=f".{target.name}.",
        suffix=".tmp",
    )
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(serialized)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, target)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise

    return target

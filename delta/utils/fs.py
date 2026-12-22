"""Filesystem and atomic JSON persistence helpers for Delta."""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any


def atomic_write_json(path: Path, payload: dict[str, Any]) -> Path:
    """Atomically write `payload` as 2-space indented UTF-8 JSON."""
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"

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


def safe_resolve_within(base_dir: Path, relative_path: str) -> Path:
    """Resolve `relative_path` under `base_dir`, raising ValueError on traversal."""
    base = Path(base_dir).resolve()
    candidate = (base / relative_path).resolve()
    candidate.relative_to(base)
    return candidate

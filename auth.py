"""Local multi-user account management and session authentication for Delta V2.

Uses Python standard library only (`hashlib.pbkdf2_hmac`, `hmac`, `secrets`)
and stores accounts/sessions in `delta_users.json` alongside per-user data
files (`delta_data_<user_id>.json`).
"""

from __future__ import annotations

import datetime
import hashlib
import hmac
import json
import os
import re
import secrets
import tempfile
from pathlib import Path
from typing import Any

from data_store import ensure_schema, load_data, save_data

_USERNAME_RE = re.compile(r"^[a-zA-Z0-9._-]{3,32}$")
_PBKDF2_ITERATIONS = 200_000


def _now_iso() -> str:
    return datetime.datetime.now().replace(microsecond=0).isoformat()


def _hash_password(password: str, salt_hex: str | None = None) -> str:
    if not isinstance(password, str) or len(password) < 6:
        raise ValueError("Password must be at least 6 characters long.")
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        _PBKDF2_ITERATIONS,
    )
    return f"{salt.hex()}:{derived.hex()}"


def _verify_password(password: str, stored_hash: str) -> bool:
    if not isinstance(password, str) or not isinstance(stored_hash, str):
        return False
    parts = stored_hash.split(":", 1)
    if len(parts) != 2:
        return False
    salt_hex, expected_hex = parts
    try:
        salt = bytes.fromhex(salt_hex)
    except ValueError:
        return False
    derived = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        _PBKDF2_ITERATIONS,
    )
    return hmac.compare_digest(derived.hex(), expected_hex)


def _public_user(user: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": user["id"],
        "username": user["username"],
        "display_name": user.get("display_name") or user["username"],
        "created_at": user.get("created_at", ""),
    }


def _atomic_write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    serialized = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    fd, tmp_name = tempfile.mkstemp(
        dir=str(path.parent),
        prefix=f".{path.name}.",
        suffix=".tmp",
    )
    try:
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
            handle.write(serialized)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


class AuthStore:
    """Manages local Delta accounts, sessions, and per-user data file paths."""

    def __init__(self, base_dir: Path, legacy_data_path: Path | None = None) -> None:
        self.base_dir = Path(base_dir)
        self.users_file = self.base_dir / "delta_users.json"
        self.legacy_data_path = (
            Path(legacy_data_path)
            if legacy_data_path is not None
            else self.base_dir / "delta_data.json"
        )

    def _load_registry(self) -> dict[str, Any]:
        if not self.users_file.exists():
            initial = {"users": [], "sessions": {}}
            _atomic_write_json(self.users_file, initial)
            return initial
        try:
            parsed = json.loads(self.users_file.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ValueError(f"Invalid JSON in {self.users_file.name}: {exc}") from exc
        if not isinstance(parsed, dict):
            raise ValueError(f"{self.users_file.name} must contain a JSON object.")
        if not isinstance(parsed.get("users"), list):
            parsed["users"] = []
        if not isinstance(parsed.get("sessions"), dict):
            parsed["sessions"] = {}
        return parsed

    def _save_registry(self, registry: dict[str, Any]) -> None:
        _atomic_write_json(self.users_file, registry)

    def has_users(self) -> bool:
        return len(self._load_registry()["users"]) > 0

    def has_legacy_data(self) -> bool:
        return (
            not self.has_users()
            and self.legacy_data_path.exists()
            and self.legacy_data_path.is_file()
        )

    def get_user_data_path(self, user_id: str) -> Path:
        registry = self._load_registry()
        for user in registry["users"]:
            if user.get("id") == user_id:
                filename = user.get("data_file") or f"delta_data_{user_id}.json"
                return self.base_dir / filename
        raise KeyError(f"User not found: {user_id}")

    def get_user_files_dir(self, user_id: str) -> Path:
        registry = self._load_registry()
        for user in registry["users"]:
            if user.get("id") == user_id:
                return self.base_dir / f"delta_files_{user_id}"
        raise KeyError(f"User not found: {user_id}")

    def _create_session(self, registry: dict[str, Any], user_id: str) -> str:
        token = secrets.token_urlsafe(32)
        registry["sessions"][token] = {
            "user_id": user_id,
            "created_at": _now_iso(),
        }
        return token

    def register(
        self,
        *,
        username: str,
        password: str,
        display_name: str | None = None,
    ) -> tuple[dict[str, Any], str, bool]:
        """Create a new local account and open a session.

        Returns `(public_user, session_token, migrated_legacy)`.
        If this is the very first account and a legacy `delta_data.json` exists,
        its contents are copied into the new user's data file (original preserved).
        """
        if not isinstance(username, str) or not _USERNAME_RE.match(username.strip()):
            raise ValueError(
                "Username must be 3-32 characters (letters, numbers, dot, underscore, or hyphen)."
            )
        clean_username = username.strip()
        clean_display = (
            display_name.strip()
            if isinstance(display_name, str) and display_name.strip()
            else clean_username
        )
        password_hash = _hash_password(password)

        registry = self._load_registry()
        lower_name = clean_username.lower()
        for existing in registry["users"]:
            if str(existing.get("username", "")).lower() == lower_name:
                raise ValueError(f"Username '{clean_username}' is already taken.")

        is_first_user = len(registry["users"]) == 0
        user_id = f"u_{secrets.token_hex(4)}"
        while any(u.get("id") == user_id for u in registry["users"]):
            user_id = f"u_{secrets.token_hex(4)}"

        data_filename = f"delta_data_{user_id}.json"
        user_data_path = self.base_dir / data_filename

        migrated = False
        if is_first_user and self.legacy_data_path.exists() and self.legacy_data_path.is_file():
            legacy_data = ensure_schema(load_data(self.legacy_data_path))
            save_data(legacy_data, user_data_path)
            migrated = True
        else:
            load_data(user_data_path)

        user_record = {
            "id": user_id,
            "username": clean_username,
            "display_name": clean_display,
            "password_hash": password_hash,
            "created_at": _now_iso(),
            "data_file": data_filename,
        }
        registry["users"].append(user_record)
        token = self._create_session(registry, user_id)
        self._save_registry(registry)

        return _public_user(user_record), token, migrated

    def login(self, *, username: str, password: str) -> tuple[dict[str, Any], str]:
        """Verify credentials and create a new session token."""
        if not isinstance(username, str) or not username.strip():
            raise ValueError("Username is required.")
        if not isinstance(password, str) or not password:
            raise ValueError("Password is required.")

        registry = self._load_registry()
        lower_name = username.strip().lower()
        matched = next(
            (u for u in registry["users"] if str(u.get("username", "")).lower() == lower_name),
            None,
        )
        if matched is None or not _verify_password(password, matched.get("password_hash", "")):
            raise ValueError("Invalid username or password.")

        token = self._create_session(registry, matched["id"])
        self._save_registry(registry)
        return _public_user(matched), token

    def logout(self, token: str | None) -> None:
        if not token:
            return
        registry = self._load_registry()
        if token in registry["sessions"]:
            del registry["sessions"][token]
            self._save_registry(registry)

    def get_user_by_token(self, token: str | None) -> dict[str, Any] | None:
        if not token:
            return None
        registry = self._load_registry()
        session = registry["sessions"].get(token)
        if not isinstance(session, dict):
            return None
        user_id = session.get("user_id")
        for user in registry["users"]:
            if user.get("id") == user_id:
                return _public_user(user)
        return None

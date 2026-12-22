"""Local HTTP server wiring Delta's domain services and accounts to the UI.

Uses only the Python standard library so Delta stays local-first and lightweight.
"""

from __future__ import annotations

import json
import mimetypes
import re
import threading
from http import HTTPStatus
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable
from urllib.parse import parse_qs, unquote, urlparse

from delta.core.auth import AuthStore
from delta.core.data_store import DEFAULT_DATA_FILE, load_data, save_data
from delta.services.bucket_list import (
    add_bucket_item,
    delete_bucket_item,
    list_bucket_items,
    update_bucket_item,
)
from delta.services.goals import (
    add_goal,
    get_active_goals,
    list_goals,
    reset_goal_start_date,
    update_goal_deadline,
    update_goal_status,
)
from delta.services.logs import get_history_logs, get_log_by_date, upsert_daily_log
from delta.services.reports import build_monthly_report, build_weekly_report
from delta.services.resources import (
    MAX_ATTACHMENT_BYTES,
    add_goal_section,
    add_goal_source,
    delete_goal_attachment,
    delete_goal_section,
    delete_goal_source,
    find_attachment,
    get_goal_resources,
    get_notes_tree,
    is_safe_inline_extension,
    rename_goal_section,
    save_goal_attachment,
    update_goal_mind_map,
    update_goal_notes,
)
from delta.services.schedules import (
    add_schedule,
    delete_schedule,
    export_schedules_ics,
    list_schedules,
    update_schedule,
)
from delta.services.sync import apply_operations
from delta.services.time_tracking import (
    add_time_log,
    delete_time_log,
    get_time_summary,
    list_time_logs,
)
from delta.utils.fs import safe_resolve_within
from delta.utils.validation import today_iso

STATIC_DIR = Path(__file__).resolve().parent.parent.parent / "static"
SESSION_COOKIE_NAME = "delta_session"

_GOAL_STATUS_RE = re.compile(r"^/api/goals/([^/]+)/status$")
_GOAL_DEADLINE_RE = re.compile(r"^/api/goals/([^/]+)/deadline$")
_GOAL_RESET_RE = re.compile(r"^/api/goals/([^/]+)/reset-start$")
_GOAL_RESOURCES_RE = re.compile(r"^/api/goals/([^/]+)/resources$")
_GOAL_NOTES_RE = re.compile(r"^/api/goals/([^/]+)/notes$")
_GOAL_MINDMAP_RE = re.compile(r"^/api/goals/([^/]+)/mindmap$")
_BUCKET_ITEM_RE = re.compile(r"^/api/bucket-list/([^/]+)$")
_GOAL_SECTIONS_RE = re.compile(r"^/api/goals/([^/]+)/sections$")
_GOAL_SECTION_ITEM_RE = re.compile(r"^/api/goals/([^/]+)/sections/([^/]+)$")
_GOAL_SOURCES_RE = re.compile(r"^/api/goals/([^/]+)/sources$")
_GOAL_SOURCE_ITEM_RE = re.compile(r"^/api/goals/([^/]+)/sources/([^/]+)$")
_GOAL_ATTACHMENTS_RE = re.compile(r"^/api/goals/([^/]+)/attachments$")
_GOAL_ATTACHMENT_ITEM_RE = re.compile(r"^/api/goals/([^/]+)/attachments/([^/]+)$")
_FILE_DOWNLOAD_RE = re.compile(r"^/api/files/([^/]+)$")
_SCHEDULE_ITEM_RE = re.compile(r"^/api/schedules/([^/]+)$")
_TIME_ITEM_RE = re.compile(r"^/api/time/([^/]+)$")

_EXTRA_CONTENT_TYPES = {
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
}


def _guess_content_type(file_path: Path) -> str:
    extra = _EXTRA_CONTENT_TYPES.get(file_path.suffix.lower())
    if extra is not None:
        return extra
    content_type, _ = mimetypes.guess_type(str(file_path))
    if content_type is None:
        return "application/octet-stream"
    if content_type.startswith("text/") or content_type in (
        "application/javascript",
        "application/json",
    ):
        return f"{content_type}; charset=utf-8"
    return content_type


class DeltaHTTPServer(ThreadingHTTPServer):
    """Threading HTTP server carrying Delta's auth store, data dir, and clock."""

    allow_reuse_address = True

    def __init__(
        self,
        server_address: tuple[str, int],
        handler_class: type[BaseHTTPRequestHandler],
        *,
        data_path: Path = DEFAULT_DATA_FILE,
        today_provider: Callable[[], str] = today_iso,
        static_dir: Path = STATIC_DIR,
    ) -> None:
        self.data_path = Path(data_path)
        self.data_dir = self.data_path.parent
        self.auth_store = AuthStore(self.data_dir, legacy_data_path=self.data_path)
        self.today_provider = today_provider
        self.static_dir = Path(static_dir).resolve()
        self.data_lock = threading.RLock()
        super().__init__(server_address, handler_class)


class DeltaRequestHandler(BaseHTTPRequestHandler):
    """Routes REST API calls (with session auth) and serves static UI files."""

    server: DeltaHTTPServer  # type: ignore[assignment]

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return

    def _allowed_cors_origin(self) -> str | None:
        origin = self.headers.get("Origin")
        if origin in (
            "https://localhost",
            "http://localhost",
            "capacitor://localhost",
        ):
            return origin
        return None

    def _send_cors_headers(self) -> None:
        allowed = self._allowed_cors_origin()
        if allowed:
            self.send_header("Access-Control-Allow-Origin", allowed)
            self.send_header("Access-Control-Allow-Credentials", "true")
            self.send_header("Vary", "Origin")
            self.send_header(
                "Access-Control-Allow-Methods",
                "GET, POST, PUT, PATCH, DELETE, OPTIONS",
            )
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Filename")

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(HTTPStatus.NO_CONTENT)
        self._send_cors_headers()
        self.end_headers()

    def _extract_token(self) -> str | None:
        auth_header = self.headers.get("Authorization", "")
        if auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()
            if token:
                return token
        raw_cookie = self.headers.get("Cookie", "")
        if raw_cookie:
            cookie = SimpleCookie()
            try:
                cookie.load(raw_cookie)
                morsel = cookie.get(SESSION_COOKIE_NAME)
                if morsel and morsel.value:
                    return morsel.value
            except Exception:
                return None
        return None

    def _require_user(self) -> tuple[dict[str, Any], Path] | None:
        token = self._extract_token()
        user = self.server.auth_store.get_user_by_token(token)
        if user is None:
            self._send_error_json("Authentication required. Please sign in.", HTTPStatus.UNAUTHORIZED)
            return None
        return user, self.server.auth_store.get_user_data_path(user["id"])

    def _session_cookie_header(self, token: str | None) -> str:
        if token is None:
            return f"{SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
        return f"{SESSION_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000"

    def _send_json(
        self,
        payload: Any,
        status: HTTPStatus = HTTPStatus.OK,
        *,
        set_cookie: str | None = None,
    ) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if set_cookie is not None:
            self.send_header("Set-Cookie", set_cookie)
        self._send_cors_headers()
        self.end_headers()
        self.wfile.write(body)

    def _send_error_json(self, message: str, status: HTTPStatus) -> None:
        self._send_json({"error": message}, status=status)

    def _read_json_body(self) -> dict[str, Any]:
        raw_length = self.headers.get("Content-Length", "0")
        try:
            length = int(raw_length)
        except ValueError as exc:
            raise ValueError("Invalid Content-Length header.") from exc
        if length == 0:
            return {}
        if length > 2_097_152:
            raise ValueError("Request body is too large.")
        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError(f"Invalid JSON request body: {exc}") from exc
        if not isinstance(parsed, dict):
            raise ValueError("Request body must be a JSON object.")
        return parsed

    def _serve_static(self, route_path: str) -> None:
        rel_path = "index.html" if route_path in ("", "/") else route_path.lstrip("/")
        try:
            candidate = safe_resolve_within(self.server.static_dir, rel_path)
        except ValueError:
            self._send_error_json("Forbidden path.", HTTPStatus.FORBIDDEN)
            return

        if not candidate.exists() or not candidate.is_file():
            self._send_error_json("Not found.", HTTPStatus.NOT_FOUND)
            return

        data = candidate.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", _guess_content_type(candidate))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        if rel_path == "sw.js":
            self.send_header("Service-Worker-Allowed", "/")
        self.end_headers()
        self.wfile.write(data)

    def _handle_exception(self, exc: Exception) -> None:
        if isinstance(exc, KeyError):
            self._send_error_json(str(exc.args[0] if exc.args else exc), HTTPStatus.NOT_FOUND)
        elif isinstance(exc, ValueError):
            self._send_error_json(str(exc), HTTPStatus.BAD_REQUEST)
        else:
            self._send_error_json(f"Internal server error: {exc}", HTTPStatus.INTERNAL_SERVER_ERROR)

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path
        params = parse_qs(parsed.query)

        if not path.startswith("/api/"):
            self._serve_static(path)
            return

        try:
            today = self.server.today_provider()

            if path == "/api/health":
                self._send_json({"ok": True, "today": today})
                return

            if path == "/api/auth/status":
                with self.server.data_lock:
                    user = self.server.auth_store.get_user_by_token(self._extract_token())
                    self._send_json(
                        {
                            "has_users": self.server.auth_store.has_users(),
                            "has_legacy_data": self.server.auth_store.has_legacy_data(),
                            "authenticated": user is not None,
                            "user": user,
                        }
                    )
                return

            if path == "/api/auth/me":
                with self.server.data_lock:
                    ctx = self._require_user()
                    if ctx is None:
                        return
                    user, _ = ctx
                    self._send_json({"user": user})
                return

            with self.server.data_lock:
                ctx = self._require_user()
                if ctx is None:
                    return
                user, user_data_path = ctx
                data = load_data(user_data_path)

                if path == "/api/data":
                    self._send_json({**data, "today": today, "user": user})
                    return

                if path == "/api/today":
                    self._send_json(
                        {
                            "date": today,
                            "active_goals": get_active_goals(data),
                            "log": get_log_by_date(data, today),
                        }
                    )
                    return

                if path == "/api/goals":
                    status_filter = params.get("status", [None])[0]
                    self._send_json(
                        {
                            "today": today,
                            "goals": list_goals(data, status=status_filter),
                        }
                    )
                    return

                if path == "/api/notes/tree":
                    self._send_json({"tree": get_notes_tree(data)})
                    return

                resources_match = _GOAL_RESOURCES_RE.match(path)
                if resources_match:
                    goal_id = unquote(resources_match.group(1))
                    section_id = params.get("section_id", [None])[0]
                    self._send_json(get_goal_resources(data, goal_id, section_id=section_id))
                    return

                file_match = _FILE_DOWNLOAD_RE.match(path)
                if file_match:
                    attachment_id = unquote(file_match.group(1))
                    att = find_attachment(data, attachment_id)
                    files_dir = self.server.auth_store.get_user_files_dir(user["id"])
                    try:
                        file_path = safe_resolve_within(files_dir, att["stored_name"])
                    except ValueError:
                        self._send_error_json("Forbidden path.", HTTPStatus.FORBIDDEN)
                        return
                    if not file_path.exists() or not file_path.is_file():
                        self._send_error_json("File not found on disk.", HTTPStatus.NOT_FOUND)
                        return
                    raw_bytes = file_path.read_bytes()
                    force_download = params.get("download", ["0"])[0] == "1"
                    disposition = (
                        "inline"
                        if (not force_download and is_safe_inline_extension(att["filename"]))
                        else "attachment"
                    )
                    self.send_response(HTTPStatus.OK)
                    self.send_header("Content-Type", att.get("content_type") or "application/octet-stream")
                    self.send_header(
                        "Content-Disposition",
                        f'{disposition}; filename="{att["filename"]}"',
                    )
                    self.send_header("Content-Length", str(len(raw_bytes)))
                    self.send_header("X-Content-Type-Options", "nosniff")
                    self.send_header("Cache-Control", "private, max-age=300")
                    self._send_cors_headers()
                    self.end_headers()
                    self.wfile.write(raw_bytes)
                    return

                if path == "/api/history":
                    self._send_json(
                        {
                            "logs": get_history_logs(
                                data,
                                filter_date=params.get("date", [None])[0],
                                filter_goal_id=params.get("goal_id", [None])[0],
                            ),
                            "goals": list_goals(data),
                        }
                    )
                    return

                if path == "/api/bucket-list":
                    self._send_json(
                        {"items": list_bucket_items(data, status=params.get("status", [None])[0])}
                    )
                    return

                if path == "/api/schedules":
                    self._send_json(
                        {
                            "schedules": list_schedules(data),
                            "goals": list_goals(data),
                        }
                    )
                    return

                if path == "/api/schedules/export.ics":
                    ics_body = export_schedules_ics(data, reference_date=today).encode("utf-8")
                    self.send_response(HTTPStatus.OK)
                    self.send_header("Content-Type", "text/calendar; charset=utf-8")
                    self.send_header(
                        "Content-Disposition",
                        'attachment; filename="delta_schedule.ics"',
                    )
                    self.send_header("Content-Length", str(len(ics_body)))
                    self._send_cors_headers()
                    self.end_headers()
                    self.wfile.write(ics_body)
                    return

                if path == "/api/time":
                    filter_goal_id = params.get("goal_id", [None])[0]
                    filter_date = params.get("date", [None])[0]
                    self._send_json(
                        {
                            "summary": get_time_summary(data, today=today, goal_id=filter_goal_id),
                            "entries": list_time_logs(
                                data,
                                goal_id=filter_goal_id,
                                filter_date=filter_date,
                            ),
                            "goals": list_goals(data),
                        }
                    )
                    return

                if path == "/api/reports/weekly":
                    ref_date = params.get("date", [None])[0] or today
                    self._send_json(build_weekly_report(data, reference_date=ref_date))
                    return

                if path == "/api/reports/monthly":
                    month = params.get("month", [None])[0] or today[:7]
                    self._send_json(build_monthly_report(data, month=month))
                    return

            self._send_error_json("API endpoint not found.", HTTPStatus.NOT_FOUND)
        except Exception as exc:
            self._handle_exception(exc)

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path
        params = parse_qs(parsed.query)

        try:
            today = self.server.today_provider()

            # Binary file upload route (must run before _read_json_body!)
            attachment_match = _GOAL_ATTACHMENTS_RE.match(path)
            if attachment_match:
                with self.server.data_lock:
                    ctx = self._require_user()
                    if ctx is None:
                        return
                    user, user_data_path = ctx
                    data = load_data(user_data_path)
                    goal_id = unquote(attachment_match.group(1))
                    section_id = params.get("section_id", [None])[0]
                    raw_length = self.headers.get("Content-Length", "0")
                    try:
                        length = int(raw_length)
                    except ValueError as exc:
                        raise ValueError("Invalid Content-Length header.") from exc
                    if length <= 0:
                        raise ValueError("Uploaded file is empty.")
                    if length > MAX_ATTACHMENT_BYTES:
                        raise ValueError("File exceeds the 25 MB upload limit.")
                    content = self.rfile.read(length)
                    raw_filename = unquote(self.headers.get("X-Filename", "file"))
                    files_dir = self.server.auth_store.get_user_files_dir(user["id"])
                    record = save_goal_attachment(
                        data,
                        goal_id,
                        filename=raw_filename,
                        content=content,
                        content_type=self.headers.get("Content-Type"),
                        files_dir=files_dir,
                        section_id=section_id,
                        today=today,
                    )
                    save_data(data, user_data_path)
                    self._send_json({"attachment": record}, status=HTTPStatus.CREATED)
                return

            body = self._read_json_body()

            if path == "/api/auth/register":
                with self.server.data_lock:
                    user, token, migrated = self.server.auth_store.register(
                        username=body.get("username", ""),
                        password=body.get("password", ""),
                        display_name=body.get("display_name"),
                    )
                self._send_json(
                    {"user": user, "token": token, "migrated_legacy": migrated},
                    status=HTTPStatus.CREATED,
                    set_cookie=self._session_cookie_header(token),
                )
                return

            if path == "/api/auth/login":
                with self.server.data_lock:
                    user, token = self.server.auth_store.login(
                        username=body.get("username", ""),
                        password=body.get("password", ""),
                    )
                self._send_json(
                    {"user": user, "token": token},
                    status=HTTPStatus.OK,
                    set_cookie=self._session_cookie_header(token),
                )
                return

            if path == "/api/auth/logout":
                with self.server.data_lock:
                    self.server.auth_store.logout(self._extract_token())
                self._send_json(
                    {"ok": True},
                    set_cookie=self._session_cookie_header(None),
                )
                return

            with self.server.data_lock:
                ctx = self._require_user()
                if ctx is None:
                    return
                _, user_data_path = ctx
                data = load_data(user_data_path)

                if path == "/api/sync":
                    sync_result = apply_operations(data, body.get("operations", []), today=today)
                    if sync_result["applied_count"] > 0:
                        save_data(data, user_data_path)
                    self._send_json({**data, "today": today, **sync_result})
                    return

                if path == "/api/today":
                    log_entry, created = upsert_daily_log(
                        data,
                        attendance=body.get("attendance"),
                        goods=body.get("goods", ""),
                        bads=body.get("bads", ""),
                        notes=body.get("notes", ""),
                        log_date=today,
                    )
                    save_data(data, user_data_path)
                    message = (
                        f"Saved daily log for {today}."
                        if created
                        else f"Updated today's existing log for {today}."
                    )
                    self._send_json(
                        {"log": log_entry, "created": created, "message": message},
                        status=HTTPStatus.CREATED if created else HTTPStatus.OK,
                    )
                    return

                if path == "/api/goals":
                    goal = add_goal(
                        data,
                        title=body.get("title", ""),
                        start_date=body.get("start_date"),
                        deadline=body.get("deadline"),
                        status=body.get("status", "active"),
                        today=today,
                    )
                    save_data(data, user_data_path)
                    self._send_json({"goal": goal}, status=HTTPStatus.CREATED)
                    return

                reset_match = _GOAL_RESET_RE.match(path)
                if reset_match:
                    goal_id = unquote(reset_match.group(1))
                    goal = reset_goal_start_date(data, goal_id, today=today)
                    save_data(data, user_data_path)
                    self._send_json({"goal": goal})
                    return

                sections_match = _GOAL_SECTIONS_RE.match(path)
                if sections_match:
                    goal_id = unquote(sections_match.group(1))
                    section = add_goal_section(
                        data,
                        goal_id,
                        title=body.get("title", ""),
                        parent_section_id=body.get("parent_section_id"),
                    )
                    save_data(data, user_data_path)
                    self._send_json({"section": section}, status=HTTPStatus.CREATED)
                    return

                sources_match = _GOAL_SOURCES_RE.match(path)
                if sources_match:
                    goal_id = unquote(sources_match.group(1))
                    section_id = params.get("section_id", [None])[0] or body.get("section_id")
                    source = add_goal_source(
                        data,
                        goal_id,
                        title=body.get("title", ""),
                        url=body.get("url", ""),
                        source_type=body.get("source_type", "other"),
                        notes=body.get("notes", ""),
                        section_id=section_id,
                        today=today,
                    )
                    save_data(data, user_data_path)
                    self._send_json({"source": source}, status=HTTPStatus.CREATED)
                    return

                if path == "/api/bucket-list":
                    item = add_bucket_item(
                        data,
                        title=body.get("title", ""),
                        category=body.get("category", ""),
                        note=body.get("note", ""),
                        mind_map=body.get("mind_map"),
                        today=today,
                    )
                    save_data(data, user_data_path)
                    self._send_json({"item": item}, status=HTTPStatus.CREATED)
                    return

                if path == "/api/schedules":
                    item = add_schedule(
                        data,
                        title=body.get("title", ""),
                        time=body.get("time", ""),
                        days=body.get("days", []),
                        goal_id=body.get("goal_id"),
                        reminder_enabled=body.get("reminder_enabled", True),
                        notes=body.get("notes", ""),
                    )
                    save_data(data, user_data_path)
                    self._send_json({"schedule": item}, status=HTTPStatus.CREATED)
                    return

                if path == "/api/time":
                    entry = add_time_log(
                        data,
                        goal_id=body.get("goal_id", ""),
                        duration_minutes=body.get("duration_minutes", 0),
                        log_date=body.get("date"),
                        note=body.get("note", ""),
                        today=today,
                    )
                    save_data(data, user_data_path)
                    self._send_json({"entry": entry}, status=HTTPStatus.CREATED)
                    return

            self._send_error_json("API endpoint not found.", HTTPStatus.NOT_FOUND)
        except Exception as exc:
            self._handle_exception(exc)

    def do_PUT(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
            with self.server.data_lock:
                ctx = self._require_user()
                if ctx is None:
                    return
                _, user_data_path = ctx
                data = load_data(user_data_path)

                notes_match = _GOAL_NOTES_RE.match(path)
                if notes_match:
                    goal_id = unquote(notes_match.group(1))
                    section_id = parse_qs(parsed.query).get("section_id", [None])[0] or body.get("section_id")
                    result = update_goal_notes(
                        data,
                        goal_id,
                        body.get("notes", ""),
                        section_id=section_id,
                    )
                    save_data(data, user_data_path)
                    self._send_json(result)
                    return

                mindmap_match = _GOAL_MINDMAP_RE.match(path)
                if mindmap_match:
                    goal_id = unquote(mindmap_match.group(1))
                    section_id = parse_qs(parsed.query).get("section_id", [None])[0] or body.get("section_id")
                    result = update_goal_mind_map(
                        data,
                        goal_id,
                        body.get("mind_map", {}),
                        section_id=section_id,
                    )
                    save_data(data, user_data_path)
                    self._send_json(result)
                    return

            self._send_error_json("API endpoint not found.", HTTPStatus.NOT_FOUND)
        except Exception as exc:
            self._handle_exception(exc)

    def do_PATCH(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
            with self.server.data_lock:
                ctx = self._require_user()
                if ctx is None:
                    return
                _, user_data_path = ctx
                data = load_data(user_data_path)

                status_match = _GOAL_STATUS_RE.match(path)
                if status_match:
                    goal_id = unquote(status_match.group(1))
                    if "status" not in body:
                        raise ValueError("Missing 'status' field.")
                    goal = update_goal_status(data, goal_id, body["status"])
                    save_data(data, user_data_path)
                    self._send_json({"goal": goal})
                    return

                deadline_match = _GOAL_DEADLINE_RE.match(path)
                if deadline_match:
                    goal_id = unquote(deadline_match.group(1))
                    if "deadline" not in body:
                        raise ValueError("Missing 'deadline' field.")
                    goal = update_goal_deadline(data, goal_id, body["deadline"])
                    save_data(data, user_data_path)
                    self._send_json({"goal": goal})
                    return

                section_item_match = _GOAL_SECTION_ITEM_RE.match(path)
                if section_item_match:
                    goal_id = unquote(section_item_match.group(1))
                    section_id = unquote(section_item_match.group(2))
                    section = rename_goal_section(data, goal_id, section_id, title=body.get("title", ""))
                    save_data(data, user_data_path)
                    self._send_json({"section": section})
                    return

                bucket_match = _BUCKET_ITEM_RE.match(path)
                if bucket_match:
                    item_id = unquote(bucket_match.group(1))
                    item = update_bucket_item(data, item_id, body)
                    save_data(data, user_data_path)
                    self._send_json({"item": item})
                    return

                schedule_match = _SCHEDULE_ITEM_RE.match(path)
                if schedule_match:
                    schedule_id = unquote(schedule_match.group(1))
                    item = update_schedule(data, schedule_id, body)
                    save_data(data, user_data_path)
                    self._send_json({"schedule": item})
                    return

            self._send_error_json("API endpoint not found.", HTTPStatus.NOT_FOUND)
        except Exception as exc:
            self._handle_exception(exc)

    def do_DELETE(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path
        params = parse_qs(parsed.query)

        try:
            with self.server.data_lock:
                ctx = self._require_user()
                if ctx is None:
                    return
                user, user_data_path = ctx
                data = load_data(user_data_path)

                source_match = _GOAL_SOURCE_ITEM_RE.match(path)
                if source_match:
                    goal_id = unquote(source_match.group(1))
                    source_id = unquote(source_match.group(2))
                    section_id = params.get("section_id", [None])[0]
                    delete_goal_source(data, goal_id, source_id, section_id=section_id)
                    save_data(data, user_data_path)
                    self._send_json({"ok": True})
                    return

                att_item_match = _GOAL_ATTACHMENT_ITEM_RE.match(path)
                if att_item_match:
                    goal_id = unquote(att_item_match.group(1))
                    attachment_id = unquote(att_item_match.group(2))
                    section_id = params.get("section_id", [None])[0]
                    files_dir = self.server.auth_store.get_user_files_dir(user["id"])
                    delete_goal_attachment(
                        data,
                        goal_id,
                        attachment_id,
                        files_dir=files_dir,
                        section_id=section_id,
                    )
                    save_data(data, user_data_path)
                    self._send_json({"ok": True})
                    return

                section_item_match = _GOAL_SECTION_ITEM_RE.match(path)
                if section_item_match:
                    goal_id = unquote(section_item_match.group(1))
                    section_id = unquote(section_item_match.group(2))
                    files_dir = self.server.auth_store.get_user_files_dir(user["id"])
                    delete_goal_section(data, goal_id, section_id, files_dir=files_dir)
                    save_data(data, user_data_path)
                    self._send_json({"ok": True})
                    return

                bucket_match = _BUCKET_ITEM_RE.match(path)
                if bucket_match:
                    item_id = unquote(bucket_match.group(1))
                    delete_bucket_item(data, item_id)
                    save_data(data, user_data_path)
                    self._send_json({"ok": True})
                    return

                schedule_match = _SCHEDULE_ITEM_RE.match(path)
                if schedule_match:
                    schedule_id = unquote(schedule_match.group(1))
                    delete_schedule(data, schedule_id)
                    save_data(data, user_data_path)
                    self._send_json({"ok": True})
                    return

                time_match = _TIME_ITEM_RE.match(path)
                if time_match:
                    time_id = unquote(time_match.group(1))
                    delete_time_log(data, time_id)
                    save_data(data, user_data_path)
                    self._send_json({"ok": True})
                    return

            self._send_error_json("API endpoint not found.", HTTPStatus.NOT_FOUND)
        except Exception as exc:
            self._handle_exception(exc)


def create_server(
    *,
    host: str = "127.0.0.1",
    port: int = 8765,
    data_path: Path = DEFAULT_DATA_FILE,
    today_provider: Callable[[], str] = today_iso,
    static_dir: Path = STATIC_DIR,
) -> DeltaHTTPServer:
    """Create and initialize a DeltaHTTPServer instance."""
    return DeltaHTTPServer(
        (host, port),
        DeltaRequestHandler,
        data_path=data_path,
        today_provider=today_provider,
        static_dir=static_dir,
    )

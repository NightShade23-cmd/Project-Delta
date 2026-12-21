"""Thin local HTTP server wiring Delta's domain modules to the web UI.

Uses only the Python standard library so V1 stays lightweight and local-first.
"""

from __future__ import annotations

import json
import mimetypes
import re
import threading
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable
from urllib.parse import parse_qs, unquote, urlparse

from data_store import DEFAULT_DATA_FILE, load_data, save_data
from goals import (
    add_goal,
    get_active_goals,
    list_goals,
    reset_goal_start_date,
    update_goal_deadline,
    update_goal_status,
)
from logs import get_history_logs, get_log_by_date, upsert_daily_log
from sync import apply_operations
from validation import today_iso

STATIC_DIR = Path(__file__).resolve().parent / "static"

_GOAL_STATUS_RE = re.compile(r"^/api/goals/([^/]+)/status$")
_GOAL_DEADLINE_RE = re.compile(r"^/api/goals/([^/]+)/deadline$")
_GOAL_RESET_RE = re.compile(r"^/api/goals/([^/]+)/reset-start$")

_EXTRA_CONTENT_TYPES = {
    ".webmanifest": "application/manifest+json; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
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
    """Threading HTTP server carrying Delta's storage path and clock provider."""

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
        self.today_provider = today_provider
        self.static_dir = Path(static_dir).resolve()
        self.data_lock = threading.RLock()
        super().__init__(server_address, handler_class)


class DeltaRequestHandler(BaseHTTPRequestHandler):
    """Routes REST API calls to domain modules and serves static UI files."""

    server: DeltaHTTPServer  # type: ignore[assignment]

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Keep console output quiet and clean for normal daily use.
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
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(HTTPStatus.NO_CONTENT)
        self._send_cors_headers()
        self.end_headers()

    def _send_json(self, payload: Any, status: HTTPStatus = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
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
        if length > 1_048_576:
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
        if route_path in ("", "/"):
            rel_path = "index.html"
        else:
            rel_path = route_path.lstrip("/")

        candidate = (self.server.static_dir / rel_path).resolve()
        try:
            candidate.relative_to(self.server.static_dir)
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

            with self.server.data_lock:
                data = load_data(self.server.data_path)

                if path == "/api/data":
                    self._send_json(
                        {
                            "goals": data["goals"],
                            "daily_logs": data["daily_logs"],
                            "today": today,
                        }
                    )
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

                if path == "/api/history":
                    filter_date = params.get("date", [None])[0]
                    filter_goal_id = params.get("goal_id", [None])[0]
                    self._send_json(
                        {
                            "logs": get_history_logs(
                                data,
                                filter_date=filter_date,
                                filter_goal_id=filter_goal_id,
                            ),
                            "goals": list_goals(data),
                        }
                    )
                    return

            self._send_error_json("API endpoint not found.", HTTPStatus.NOT_FOUND)
        except Exception as exc:
            self._handle_exception(exc)

    def do_POST(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
            today = self.server.today_provider()

            with self.server.data_lock:
                data = load_data(self.server.data_path)

                if path == "/api/sync":
                    operations = body.get("operations", [])
                    sync_result = apply_operations(data, operations, today=today)
                    if sync_result["applied_count"] > 0:
                        save_data(data, self.server.data_path)
                    self._send_json(
                        {
                            "goals": data["goals"],
                            "daily_logs": data["daily_logs"],
                            "today": today,
                            **sync_result,
                        }
                    )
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
                    save_data(data, self.server.data_path)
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
                    save_data(data, self.server.data_path)
                    self._send_json({"goal": goal}, status=HTTPStatus.CREATED)
                    return

                reset_match = _GOAL_RESET_RE.match(path)
                if reset_match:
                    goal_id = unquote(reset_match.group(1))
                    goal = reset_goal_start_date(data, goal_id, today=today)
                    save_data(data, self.server.data_path)
                    self._send_json({"goal": goal})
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
                data = load_data(self.server.data_path)

                status_match = _GOAL_STATUS_RE.match(path)
                if status_match:
                    goal_id = unquote(status_match.group(1))
                    if "status" not in body:
                        raise ValueError("Missing 'status' field.")
                    goal = update_goal_status(data, goal_id, body["status"])
                    save_data(data, self.server.data_path)
                    self._send_json({"goal": goal})
                    return

                deadline_match = _GOAL_DEADLINE_RE.match(path)
                if deadline_match:
                    goal_id = unquote(deadline_match.group(1))
                    if "deadline" not in body:
                        raise ValueError("Missing 'deadline' field.")
                    goal = update_goal_deadline(data, goal_id, body["deadline"])
                    save_data(data, self.server.data_path)
                    self._send_json({"goal": goal})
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
    load_data(data_path)
    return DeltaHTTPServer(
        (host, port),
        DeltaRequestHandler,
        data_path=data_path,
        today_provider=today_provider,
        static_dir=static_dir,
    )

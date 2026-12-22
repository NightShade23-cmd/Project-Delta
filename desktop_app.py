"""Standalone Windows desktop entrypoint for Delta V1.

Runs Delta's local HTTP server in a background thread and opens the UI inside
a native WebView2 desktop window (no browser bar, no console window).
"""

from __future__ import annotations

import argparse
import ctypes
import os
import sys
import threading
import webbrowser
from pathlib import Path

from delta.core.server import create_server


def resource_dir() -> Path:
    """Return the bundled `static/` directory path (works both frozen and from source)."""
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    return base / "static"


def _is_writable_dir(directory: Path) -> bool:
    try:
        directory.mkdir(parents=True, exist_ok=True)
        probe = directory / ".delta_write_probe"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink()
        return True
    except OSError:
        return False


def resolve_default_data_file() -> Path:
    """Store `delta_data.json` beside the app when writable, else under %LOCALAPPDATA%."""
    if getattr(sys, "frozen", False):
        app_dir = Path(sys.executable).resolve().parent
        if _is_writable_dir(app_dir):
            return app_dir / "delta_data.json"
        local_app_data = os.environ.get("LOCALAPPDATA")
        fallback_dir = (
            Path(local_app_data) / "Delta"
            if local_app_data
            else Path.home() / ".delta"
        )
        fallback_dir.mkdir(parents=True, exist_ok=True)
        return fallback_dir / "delta_data.json"
    return Path(__file__).resolve().parent / "delta_data.json"


def _bind_server(host: str, port: int, data_path: Path, static_dir: Path):
    try:
        return create_server(
            host=host,
            port=port,
            data_path=data_path,
            static_dir=static_dir,
        )
    except OSError:
        return create_server(
            host=host,
            port=0,
            data_path=data_path,
            static_dir=static_dir,
        )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Delta V1 Desktop Application.")
    parser.add_argument(
        "--lan",
        action="store_true",
        help="Allow mobile devices on the same Wi-Fi / Tailscale to sync with this PC.",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=8765,
        help="Preferred local TCP port (default: 8765).",
    )
    parser.add_argument(
        "--data-file",
        type=Path,
        default=None,
        help="Custom path to delta_data.json.",
    )
    return parser.parse_args()


def main() -> None:
    if sys.platform == "win32":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(
                "Delta.ProgressTracker.V2"
            )
        except Exception:
            pass

    args = parse_args()
    host = "0.0.0.0" if args.lan else "127.0.0.1"
    data_path = args.data_file or resolve_default_data_file()
    static_dir = resource_dir()
    icon_path = static_dir / "icons" / "delta.ico"

    server = _bind_server(host, args.port, data_path, static_dir)
    actual_port = server.server_address[1]
    url = f"http://127.0.0.1:{actual_port}"

    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        try:
            import webview  # type: ignore[import-not-found]
        except ImportError:
            webbrowser.open(url)
            thread.join()
            return

        webview.create_window(
            title="Delta",
            url=url,
            width=1024,
            height=760,
            min_size=(380, 560),
            text_select=True,
        )
        start_kwargs = {"private_mode": False}
        if icon_path.exists():
            start_kwargs["icon"] = str(icon_path)
        webview.start(**start_kwargs)
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()

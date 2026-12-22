"""Entry point for running Delta V1 locally."""

from __future__ import annotations

import argparse
import socket
import threading
import webbrowser
from pathlib import Path

from delta.core.data_store import DEFAULT_DATA_FILE
from delta.core.server import create_server


def _detect_lan_ip() -> str | None:
    """Best-effort detection of the PC's primary LAN IPv4 address."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("10.255.255.255", 1))
            ip = sock.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
    except OSError:
        return None
    return None


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run Delta V1 MVP local progress tracker.")
    parser.add_argument(
        "--host",
        default="127.0.0.1",
        help="Host interface to bind (default: 127.0.0.1).",
    )
    parser.add_argument(
        "--lan",
        action="store_true",
        help="Bind on 0.0.0.0 so your phone on the same Wi-Fi (or Tailscale) can connect.",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=8765,
        help="Preferred TCP port (default: 8765; auto-selects free port if busy).",
    )
    parser.add_argument(
        "--data-file",
        type=Path,
        default=DEFAULT_DATA_FILE,
        help="Path to delta_data.json (default: project directory).",
    )
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Do not automatically open the browser window.",
    )
    return parser.parse_args()


def _bind_server(host: str, port: int, data_path: Path):
    try:
        return create_server(host=host, port=port, data_path=data_path)
    except OSError:
        return create_server(host=host, port=0, data_path=data_path)


def main() -> None:
    args = parse_args()
    bind_host = "0.0.0.0" if args.lan else args.host
    server = _bind_server(bind_host, args.port, args.data_file)
    host, actual_port = server.server_address[:2]
    local_host = "127.0.0.1" if host == "0.0.0.0" else host
    url = f"http://{local_host}:{actual_port}"

    print(f"Delta V1 is running on PC at {url}")
    if host == "0.0.0.0":
        lan_ip = _detect_lan_ip()
        if lan_ip:
            print(f"Open on your phone (same Wi-Fi): http://{lan_ip}:{actual_port}")
        else:
            print(f"LAN mode enabled on port {actual_port} — open http://<this-pc-ip>:{actual_port} on your phone.")
        print("Tip: For off-Wi-Fi access & HTTPS PWA install, connect via Tailscale.")
    print(f"Data file: {Path(args.data_file).resolve()}")
    print("Press Ctrl+C to stop.")

    if not args.no_browser:
        threading.Timer(0.25, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping Delta V1...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

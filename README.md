<div align="center">
  <img src="static/icons/icon.svg" alt="Delta Logo" width="110" />
  <h1>Delta</h1>
  <p><strong>A lightweight, local-first personal progress &amp; skill-building studio for PC and mobile.</strong></p>
  <p>
    Daily check-ins &bull; Goals &amp; deadlines &bull; Bucket List &bull; Interactive Mind-Maps &bull; Notes &amp; files &bull; Time tracking &bull; Schedules &amp; reports
  </p>

  <p>
    <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-d4a82a.svg" /></a>
    <img alt="Python 3.10+" src="https://img.shields.io/badge/Python-3.10%2B-1f3a52.svg" />
    <img alt="Zero Runtime Dependencies" src="https://img.shields.io/badge/Backend-Zero%20External%20Deps-09694b.svg" />
    <a href="https://github.com/NightShade23-cmd/Project-Delta/releases"><img alt="Releases" src="https://img.shields.io/github/v/release/NightShade23-cmd/Project-Delta?include_prereleases&label=Release" /></a>
    <a href="https://github.com/sponsors/NightShade23-cmd"><img alt="Sponsor" src="https://img.shields.io/badge/Sponsor-GitHub%20Sponsors-ea4aaa.svg" /></a>
  </p>
</div>

---

## Why Delta?

Most personal growth apps make you either **assemble a complicated workspace from templates** or **juggle 4–5 separate subscriptions** across habits, notes, timers, mind-maps, and calendars.

**Delta** brings the entire skill-building loop into one calm, fast, zero-dependency app where **your data stays yours** in clean local JSON files and folders.

- No cloud lock-in or monthly subscriptions
- Zero external Python runtime dependencies (stdlib only)
- Classic, minimal, deeply customizable UI across Windows, Android, and browsers
- Works **100% standalone offline on mobile** — or syncs with your PC over LAN / Tailscale

---

## Features

- **Today (Daily Check-in)** — Mark daily attendance (`Present` / `Missed`) for active goals, write structured **Goods**, **Bads**, and **Notes**, and safely update today's log in-place.
- **Goals & Deadlines** — Manage `active`, `paused`, and `completed` goals with optional (`null`) deadlines and **"New Start"** resets that preserve historical records.
- **Bucket List & Sub-Divisions** — Track overall life/project ambitions with checkable sub-divisions synced directly to an interactive mind-map planner.
- **Interactive Mind-Maps** — Built into both **Bucket List** and **Notes** (drag nodes, pan, zoom, auto-layout, color-tag, mark done, double-click rename, plus **Day Plan** and **Journey Roadmap** templates). Works with mouse and touch.
- **Notes, Sub-Sections, Sources & Attachments** — Expandable goal notes tree in the sidebar with nested sub-sections, categorized links/sources, and local file uploads (PDF, DOC/DOCX, PPT/PPTX, spreadsheets, images, media — up to 25 MB per file).
- **Time Recording** — Persistent live session timer + manual entries aggregated across **daily**, **weekly (Mon–Sun)**, **monthly**, and **overall** totals.
- **Daily Schedule & Reminders** — Recurring weekly reminders with in-app/browser notifications and **`.ics` calendar export** (with alarms) for phone/PC calendar apps.
- **Weekly & Monthly Reports** — Crisp inline SVG **line graphs**, stacked attendance bar charts, time-invested bar charts, and per-goal progress bars (works online and offline).
- **Local Multi-User Accounts** — Salted `PBKDF2-SHA256` password hashing (`delta_users.json`) with isolated per-user data (`delta_data_<id>.json`) and file folders (`delta_files_<id>/`).
- **Appearance & Minimalism Studio** — 6 coordinated Light/Dark palettes (**Classic**, **Rock Emerald**, **Solid Gold**, **Liquid Silver**, **Matte Onyx**, **Opal**), **Match System** mode, 5 offline font styles, text size & card surface styles (including frosted translucent), ON/OFF toggle switches, options to hide icons/hints/sections, sliding sidebar, and interactive goal/skill background doodles.

---

## Download & Install

### Windows (PC)
1. Download **`Delta.exe`** from the latest [GitHub Release](https://github.com/NightShade23-cmd/Project-Delta/releases).
2. Place it inside its own folder (e.g., `Documents\Delta\`) so its local data files stay neatly alongside it.
3. Double-click `Delta.exe` — no Python installation required.
   > *Note:* Because `Delta.exe` is currently unsigned, Windows SmartScreen may show *"Windows protected your PC"*. Click **More info → Run anyway** (or build it yourself from source below).

### Android (APK)
1. Download **`Delta-Android.apk`** from the latest [GitHub Release](https://github.com/NightShade23-cmd/Project-Delta/releases) (or from the **Actions** tab artifacts).
2. Install it on your Android device.
3. Tap **Continue Offline (This Device)** to use Delta completely standalone with no PC needed — or tap **Connect to PC Server** to sync with a PC running `Delta.exe --lan` or Tailscale.

*(iOS `.ipa` builds require macOS + Xcode. On iPhone/iPad, open Delta's LAN/Tailscale URL in Safari → **Share → Add to Home Screen**.)*

### Run from Source

```powershell
git clone https://github.com/NightShade23-cmd/Project-Delta.git
cd Project-Delta
python main.py
```

Optional flags:
- `--lan` — bind on `0.0.0.0` so phones on the same Wi-Fi (or Tailscale) can connect and sync
- `--port 8765` — preferred local port
- `--data-file path/to/delta_data.json` — custom data file location
- `--no-browser` — run server without opening a browser window

### Build Windows `Delta.exe` Locally

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install pyinstaller pywebview
.\build_desktop.ps1
.\install_desktop.ps1   # Optional: adds Start Menu & Desktop shortcuts
```

---

## Project Structure

| Path | Responsibility |
| --- | --- |
| `data_store.py` | Atomic UTF-8 JSON persistence (`load_data` / `save_data`) with backward-compatible schema migration |
| `auth.py` | Local user accounts, salted `PBKDF2-SHA256` hashing, sessions & per-user isolation |
| `goals.py` / `logs.py` | Core goal management, daily check-in upsert & history resolution |
| `bucket_list.py` / `mindmap.py` | Bucket List CRUD & shared mind-map validation/normalization |
| `resources.py` | Nested notes sub-sections, learning sources & file attachments |
| `schedules.py` / `time_tracking.py` / `reports.py` | Reminders + `.ics` export, time aggregation & weekly/monthly report builders |
| `sync.py` / `server.py` | Offline outbox replay & thread-safe stdlib HTTP API with CORS |
| `desktop_app.py` / `main.py` | Windows WebView2 desktop shell & CLI/LAN server entrypoint |
| `static/` | Modular zero-build ES-module UI, SVG charts, interactive mind-map, doodles, themes & PWA |
| `mobile/` | Capacitor Android wrapper reusing `static/` |
| `tests/test_delta.py` | Unit & end-to-end test suite |

## Running Tests

```powershell
python -m unittest discover -s tests -v
```

---

## Privacy & Security

- Delta is **100% local-first** — there is no analytics, telemetry, or external backend.
- It is intended for **personal PC, trusted home Wi-Fi (`--lan`), or private encrypted networks (such as Tailscale)** — not direct public internet exposure.
- See [SECURITY.md](SECURITY.md) for the full local threat model and vulnerability reporting guidance.

---

## Roadmap (Delta V3)

- [ ] On-device SQLite / IndexedDB storage for full offline binary attachments on mobile
- [ ] Optional encrypted cloud backup / WebDAV sync
- [ ] Signed Windows installer & signed Android release keystore
- [ ] Keyboard shortcuts & global search across goals, notes, and logs
- [ ] Deeper habit insights & exportable PDF progress reports

---

## Support Delta

If Delta helps you build consistency and track what matters to you, consider:
- **Starring** the repository so others can discover it
- **Opening issues** with feedback or ideas from your daily use
- **Sponsoring development** via [GitHub Sponsors](https://github.com/sponsors/NightShade23-cmd) to help fund code-signing certificates, mobile store fees, and V3 development

## Contributing & License

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md).

Released under the [MIT License](LICENSE).

# Changelog

All notable changes to Delta are documented here.

## v2.0.0 (2026-12-22)

### Added
- **Local account system** with salted `PBKDF2-SHA256` password hashing, per-user JSON files, and automatic non-destructive migration of legacy `delta_data.json`.
- **Bucket List** with checkable sub-divisions and synchronized interactive Mind-Map view.
- **Interactive Mind-Map planner** (mouse & touch drag, pan, zoom, auto-layout, color tags, done toggles, Day Plan & Journey Roadmap templates) embedded in both Bucket List and Notes.
- **Notes, Nested Sub-Sections, Sources & File Attachments** (docs, presentations, PDFs, photos, and other files up to 25 MB per file with safe inline preview / download).
- **Time Recording** with persistent live session timer, manual entries, and daily / weekly / monthly / overall breakdowns.
- **Daily Schedule & Reminders** with browser/desktop notifications and RFC 5545 `.ics` calendar export with alarms.
- **Weekly & Monthly Reports** with inline zero-dependency SVG line graphs, stacked attendance bar charts, time bars, and per-goal progress bars.
- **Appearance & Layout Studio** featuring 6 coordinated Light/Dark themes (**Classic**, **Rock Emerald**, **Solid Gold**, **Liquid Silver**, **Matte Onyx**, **Opal**), system theme matching, 5 offline font styles, text sizes, card styles, ON/OFF toggle switches, and options to hide icons, hints, or sections.
- **Brand identity**: custom geometric Delta prism logo (transparent desktop `.ico`, custom Android adaptive launcher icons, theme-reactive inline SVG) and locked custom `DELTA` vector wordmark.
- **Interactive goal & skill doodle background** (24 minimalist symbols reacting to cursor movement on desktop and touch ripples on mobile).
- **Standalone mobile offline mode** (*Continue Offline — This Device*) with client-side reports and optional PC LAN/Tailscale sync.
- **Packaging**: standalone Windows `Delta.exe` (`PyInstaller` + `pywebview`) and GitHub Actions Android APK workflow (Capacitor).

## v1.0.0 (2026-12-21)

### Added
- Core local-first MVP with atomic `delta_data.json` persistence (`load_data` / `save_data`).
- **Today** daily check-in (`present` / `missed`, Goods/Bads/Notes, safe in-place overwrite).
- **Goals & Deadlines** management (status filtering, optional `null` deadlines, "new start" resets).
- **History / Log** reverse-chronological timeline with goal title resolution and date/goal filters.
- Initial PWA manifest, Service Worker, offline snapshot cache/outbox, and `--lan` sync mode.

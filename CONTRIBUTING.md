# Contributing to Delta

Thank you for helping improve Delta! Whether you're reporting a bug, suggesting a feature, or submitting a pull request, contributions are welcome.

## Development Setup

Requirements:
- Python 3.10+ (zero external runtime dependencies)
- Node.js 18+ (only needed for bundling `mobile/www` with Capacitor)

Run from source:

```powershell
python main.py
```

Run the test suite:

```powershell
python -m unittest discover -s tests -v
```

## Guidelines

1. Keep the core backend **zero-dependency** (Python standard library only) so Delta stays fast, portable, and easy to audit.
2. Keep persistence (`data_store.py`), domain logic (`goals.py`, `logs.py`, `bucket_list.py`, `mindmap.py`, `resources.py`, `schedules.py`, `time_tracking.py`, `reports.py`, `auth.py`, `sync.py`), and UI views (`static/views/`) cleanly separated.
3. Never commit personal data files (`delta_data*.json`, `delta_users.json`, `delta_files_*/`).
4. Add or update unit tests in `tests/test_delta.py` for behavioral changes and ensure all tests pass before opening a PR.
5. Bump the Service Worker cache name in `static/sw.js` when changing frontend assets.
6. Run `node mobile/scripts/prepare-www.mjs` if you want to verify the Capacitor web bundle locally.

## Reporting Bugs & Ideas

Use the issue templates under **Issues → New issue** to include your platform (Windows `.exe`, Android APK, or Browser), steps to reproduce, and expected behavior.

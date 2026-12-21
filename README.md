# Delta — V1 MVP

A lightweight, local-first personal progress tracker built with Python's standard library and packaged as an installable **Windows desktop app (`Delta.exe`)**, an **Android app (Capacitor `.apk`)**, and an **offline-capable PWA** (works on iOS via Safari Add to Home Screen too). All canonical PC data is persisted in a single human-readable JSON file (`delta_data.json`).

## Architecture

| File / Directory | Responsibility |
| --- | --- |
| `data_store.py` | Local persistence (`load_data` / `save_data`) with auto-initialization and atomic UTF-8, 2-space indented writes to `delta_data.json`. |
| `validation.py` | Shared ISO date validation (`YYYY-MM-DD`) and optional `null` date normalization. |
| `goals.py` | Pure goal management logic (ID generation, status filtering, add, mutate status, edit/clear deadline, reset `start_date`). |
| `logs.py` | Pure daily check-in & history logic (strict unique `date` upsert, active-goal enforcement, reverse-chronological sorting, goal title resolution, attendance summary). |
| `sync.py` | Pure ordered replay of offline client mutations (including temporary ID remapping and safe log merging). |
| `server.py` | Thin thread-safe stdlib `http.server` REST API with CORS support for Capacitor mobile origins. |
| `main.py` | Browser/server entrypoint (`127.0.0.1` or `--lan` / `0.0.0.0`). |
| `desktop_app.py` | Standalone Windows desktop entrypoint opening Delta inside a native WebView2 window (no browser bar, no console). |
| `build_desktop.ps1` | Rebuilds standalone `dist\Delta.exe` via PyInstaller. |
| `install_desktop.ps1` | Installs `Delta.exe` to `%LOCALAPPDATA%\Programs\Delta\` and creates Start Menu + Desktop shortcuts. |
| `static/` | Modular UI (`index.html`, `styles.css`, `app.js`, `api.js`, `offline_store.js`, `dom.js`, `sw.js`, `manifest.webmanifest`, `views/`, `icons/`). |
| `mobile/` | Capacitor Android wrapper reusing `static/` cleanly. |
| `.github/workflows/build-android.yml` | GitHub Actions workflow that builds and uploads `Delta-Android-APK` (`app-debug.apk`) in the cloud (no Android Studio needed locally). |
| `tests/test_delta.py` | Unit and end-to-end tests covering persistence, domain rules, sync replay, CORS, PWA assets, and API flows. |

## Install on Windows (PC)

1. Double-click `dist\Delta.exe` to run it portably — **or** run the installer script to add Start Menu & Desktop shortcuts:
   ```powershell
   .\install_desktop.ps1
   ```
2. To rebuild `dist\Delta.exe` after editing code:
   ```powershell
   .\build_desktop.ps1
   ```
3. To allow your phone to sync with the running desktop app over Wi-Fi/Tailscale, launch it with:
   ```powershell
   Delta.exe --lan
   ```
Your data file is stored right beside `Delta.exe` (`delta_data.json`), or under `%LOCALAPPDATA%\Delta\` if the executable folder is read-only.

## Install on Android (APK via Capacitor)

Because Android SDK is not required locally, the easiest path is the included GitHub Actions workflow:
1. Push this project to a GitHub repository.
2. Open **Actions → Build Delta Android APK** (runs automatically on push or click **Run workflow**).
3. Download the **`Delta-Android-APK`** artifact, transfer `app-debug.apk` to your Android phone, and install it.

> If you install Android Studio locally later, you can also run inside `mobile/`:
> `npm install` → `npm run android:init` → `npm run android:open`.

**Syncing Android with PC:**
- By default the Android app works 100% standalone offline.
- Tap the **Sync / Offline** pill in the header to enter your PC's URL (e.g., `http://192.168.1.42:8765` on same Wi-Fi with `--lan`, or your private `https://...ts.net` Tailscale URL) and tap **Save & Sync**.

## Install on iOS (PWA)

Apple requires macOS + Xcode to build sideloaded `.ipa` files. On iPhone/iPad:
1. Run `python main.py --lan` (or expose via `tailscale serve https / http://127.0.0.1:8765` for full offline launch).
2. Open the URL in Safari → **Share → Add to Home Screen**.

## Running Tests

```powershell
python -m unittest discover -s tests -v
```

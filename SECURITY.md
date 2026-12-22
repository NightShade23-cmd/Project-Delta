# Security Policy

## Scope & Threat Model

Delta is designed as a **local-first personal progress tracker** intended to run on:
- Your own PC (`127.0.0.1` / `Delta.exe`)
- Your trusted home Wi-Fi (`--lan`)
- Private encrypted overlays such as **Tailscale**

It is **not** intended to be exposed directly to the public internet without a proper HTTPS reverse proxy and hardened firewall rules.

## What Delta Does for Local Safety

- Passwords are stored as salted `PBKDF2-SHA256` hashes (`200,000` iterations) in `delta_users.json` — never in plain text.
- Atomic JSON writes (`fsync` + `os.replace`) prevent partial/corrupted saves.
- Each account's data (`delta_data_<user_id>.json`) and uploaded files (`delta_files_<user_id>/`) are isolated per user.
- File uploads sanitize filenames, block path traversal, cap size at 25 MB, set `X-Content-Type-Options: nosniff`, and force `Content-Disposition: attachment` for non-image/non-PDF files.
- Source URLs are restricted to `http://` and `https://`.
- UI rendering uses safe `textContent` DOM creation (no `innerHTML` with user content).

## Reporting a Vulnerability

If you find a security issue, please avoid posting exploit details in a public issue. Instead, use GitHub's **Security → Report a vulnerability** (Private Vulnerability Reporting) if enabled on this repository, or open a minimal issue asking to coordinate privately.

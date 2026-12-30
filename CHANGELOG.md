# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-30

### Added
- **Synchronized Table & Raw Text Views**: Edit `hosts` entries in a searchable, filterable, sortable, and paginated table or switch to a CodeMirror 6 raw text editor with syntax and error highlighting.
- **Lossless Round-Trip Parsing & Windows Encodings**: Preserves prose comments, blank lines, inline annotations, and disabled entries (`# 10.0.0.5 ...`); supports UTF-8, UTF-16 LE/BE with BOM, and ANSI/Windows-1252 files.
- **Smart Upsert**: Adding an existing domain updates its IP in place and re-enables disabled entries while keeping separate IPv4 and IPv6 mappings.
- **Built-in DNS Lookup (Single & Bulk)**:
  - Extract hostnames from full URLs or domains and resolve `A` (IPv4) records via **DNS-over-HTTPS (DoH)** or **UDP/TCP** (port 53 with automatic TCP fallback).
  - 8 built-in DNS presets (Cloudflare, Google, Quad9, AdGuard) plus persistent custom DoH and UDP/TCP DNS servers.
  - Concurrent bulk URL lookup (up to 8 parallel workers) with multi-IP selection, TTL metadata, and Retry/Skip controls, plus one-click row IP re-lookup.
- **Duplicate & Conflict Cleanup**: Separate preview-before-apply dialogs to remove canonical duplicates (IPv4 & IPv6) and resolve conflicting IPs per hostname.
- **Import, Export & Draft Protection**: Import/export external `hosts` files, Undo/Redo draft history (`Ctrl+Z`, `Ctrl+Y` / `Ctrl+Shift+Z`), and unsaved-changes confirmation.
- **Keyboard Shortcuts**: `Ctrl+S` (save), `Ctrl+O` (open), `Ctrl+Z` (undo), and `Ctrl+Y` / `Ctrl+Shift+Z` (redo).

### Security & Reliability
- **UAC Administrator Elevation**: Embeds a `requireAdministrator` Windows manifest for editing `%SystemRoot%\System32\drivers\etc\hosts` and flushing the DNS cache.
- **Pre-Save Validation & Atomic Writes**: Validates IPs, hostnames, and custom DNS endpoints before disk/network operations and writes via temp-file swap (`sync_all` + rename).
- **Automatic Backups & Restore**: Stores up to 20 timestamped backups in `%LOCALAPPDATA%\host-editor\backups\` with an in-app Restore dialog and manual backup support.
- **Windows DNS Cache Flush**: Runs `%SystemRoot%\System32\ipconfig.exe /flushdns` after saving or restoring the system `hosts` file (configurable toggle + manual trigger).
- **Strict WebView CSP**: Enforces Content Security Policy in `tauri.conf.json`.

### Build & Installer
- Configured Windows NSIS (`.exe`) and MSI (`.msi`) bundling with `webviewInstallMode` set to `offlineInstaller` in `src-tauri/tauri.conf.json`.

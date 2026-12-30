<div align="center">
  <img src="src-tauri/icons/128x128.png" alt="SolidStack Hosts Editor icon" width="96" height="96" />
  <h1>SolidStack Hosts Editor</h1>
  <p>A fast, safe Windows desktop utility for managing your <code>hosts</code> file with built-in DNS-over-HTTPS lookup, duplicate/conflict cleanup, automatic backups, and one-click DNS cache flushing.</p>
</div>

---

## Why This Exists

Managing the Windows `hosts` file (`C:\Windows\System32\drivers\etc\hosts`) manually is tedious and easy to get wrong:

- You have to launch an editor as Administrator and navigate into a buried system directory.
- Toggling entries with `#`, fixing typos, or cleaning up stale mappings by hand frequently leaves behind broken syntax, duplicate rows, or conflicting IPs.
- When resolving a domain's real public IP behind an ISP that intercepts or poisons standard DNS traffic, the usual workflow means opening an external site like `dnschecker.org`, picking a resolver, copying the IP, checking whether the domain already exists in `hosts`, pasting it in, saving, and manually running `ipconfig /flushdns`.

**SolidStack Hosts Editor** replaces that multi-step routine with a single native desktop app built on Tauri v2, Rust, and React. It opens elevated automatically, loads your system `hosts` file immediately, resolves domains directly over **DNS-over-HTTPS (DoH)** or **UDP/TCP**, and protects every save with pre-save validation, atomic writes, timestamped backups, and automatic Windows DNS cache flushing.

---

## Key Features

### Structured & Raw Editing
- **Synchronized Table & Raw Text Views** — Edit entries in a searchable, sortable table or switch to a CodeMirror-powered raw text editor at any time without losing sync.
- **Lossless Round-Trip Fidelity** — Preserves header/prose comments, blank lines, and inline annotations. Splits multi-hostname lines into individually manageable rows and cleanly distinguishes disabled entries (`# 10.0.0.5 staging.local`) from regular comments.
- **Smart Add-or-Update (Upsert)** — Adding a domain that already exists updates its IP in place and automatically re-enables it if disabled, while preserving dual-stack IPv4 and IPv6 mappings for the same hostname.
- **Windows Encoding Support** — Reads UTF-8, UTF-16 LE/BE (with BOM, e.g. from PowerShell `Out-File`), and legacy ANSI/Windows-1252 `hosts` files without failing.

### Built-in DNS Lookup (Single & Bulk)
- **Add from URL** — Paste a full URL (`https://sub.example.com/path?q=1`) or bare domain; the app extracts and normalizes the hostname, resolves IPv4 (`A`) records, and adds or updates the entry.
- **DNS-over-HTTPS (DoH) by Default** — Bypasses ISP transparent DNS hijacking, with optional standard **UDP/TCP** (port 53, including automatic TCP fallback on truncated responses) for local or corporate resolvers.
- **Bulk Add from URL** — Paste dozens of URLs (one per line) and resolve them concurrently (bounded to 8 parallel workers) with per-row multi-IP selection, TTL metadata, and Retry/Skip controls before applying.
- **One-Click IP Re-lookup** — Refresh any existing row's IP directly from the table using your active DNS server.
- **Custom DNS Servers** — Add and persist custom DoH (`https://...`) or UDP/TCP (`ip[:port]`) resolvers alongside 8 built-in presets.

### Cleanup, Safety & Recovery
- **Duplicate Removal & Conflict Resolution** — Separate, preview-before-apply tools for removing exact canonical duplicates (IPv4 & IPv6) and resolving conflicting IPs per hostname and IP family.
- **Pre-Save Validation & Atomic Writes** — Blocks invalid IPs, invalid hostnames, and newline injection before touching disk; writes via temp-file swap (`sync_all` + rename) with safe fallback.
- **Automatic Backups & Restore** — Creates a timestamped snapshot in local AppData before every overwrite (retaining the 20 most recent backups) with an in-app Restore dialog and manual backup support.
- **Windows DNS Cache Flush** — Automatically runs `%SystemRoot%\System32\ipconfig.exe /flushdns` after saving or restoring the system `hosts` file (configurable toggle + manual trigger).
- **Import / Export & Draft Protection** — Import entries from external hosts files, export validated copies, undo/redo any draft change, and get prompted before discarding unsaved edits.

---

## Common Use Cases

- **Bypassing ISP DNS interception** — Resolve real IPs over Cloudflare, Google, Quad9, or AdGuard DoH and write them straight to `hosts`.
- **Local & staging environment routing** — Toggle sets of development or staging host overrides on/off in bulk with checkboxes and filters.
- **Cleaning up legacy `hosts` files** — Find and remove accumulated duplicates or conflicting IP assignments with a clear preview before applying.
- **Managing multiple `hosts` profiles** — Open, edit, import, and export standalone `hosts` files without touching the system file.

---

## Built-in DNS Presets

| Provider   | Protocol | Endpoint                                  |
| ---------- | -------- | ----------------------------------------- |
| Cloudflare | DoH      | `https://cloudflare-dns.com/dns-query`    |
| Google     | DoH      | `https://dns.google/dns-query`            |
| Quad9      | DoH      | `https://dns.quad9.net/dns-query`         |
| AdGuard    | DoH      | `https://dns.adguard-dns.com/dns-query`   |
| Cloudflare | UDP/TCP  | `1.1.1.1:53`                              |
| Google     | UDP/TCP  | `8.8.8.8:53`                              |
| Quad9      | UDP/TCP  | `9.9.9.9:53`                              |
| AdGuard    | UDP/TCP  | `94.140.14.14:53`                         |

---

## Getting Started

> [!IMPORTANT]
> **Windows Only:** SolidStack Hosts Editor is designed for Windows 10/11. The compiled executable embeds a Windows UAC manifest (`requireAdministrator`) so it can read and save `C:\Windows\System32\drivers\etc\hosts` and flush the Windows DNS cache.

### Prerequisites

- **OS:** Windows 10 or Windows 11 (x64)
- **Node.js:** v20+ and **pnpm** (`npm install -g pnpm`)
- **Rust:** Stable toolchain via [rustup](https://rustup.rs/) (edition 2024)
- **C++ Build Tools:** [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the *Desktop development with C++* workload
- **WebView2:** Pre-installed on Windows 11 and modern Windows 10

### Install & Run in Development

```powershell
git clone https://github.com/isalindrawan/solidstack-hosts-editor.git
cd solidstack-hosts-editor
pnpm install
pnpm tauri dev
```

> [!NOTE]
> When running `pnpm tauri dev`, Windows will prompt for UAC Administrator elevation because `solidstack-hosts-editor.exe` embeds `src-tauri/app.manifest`.

### Build Release Installer

```powershell
pnpm tauri build
```

Bundled installers (NSIS / MSI) are output to `src-tauri/target/release/bundle/`.

---

## Keyboard Shortcuts

| Shortcut                       | Action                    |
| ------------------------------ | ------------------------- |
| `Ctrl+S`                       | Save current hosts file   |
| `Ctrl+O`                       | Open a hosts file         |
| `Ctrl+Z`                       | Undo last draft change    |
| `Ctrl+Y` / `Ctrl+Shift+Z`      | Redo draft change         |

---

## Data Storage & Security

- **System hosts file:** `%SystemRoot%\System32\drivers\etc\hosts`
- **Settings:** `%LOCALAPPDATA%\solidstack-hosts-editor\settings.json` (theme preference, auto-flush DNS toggle, selected DNS server, custom DNS servers)
- **Backups:** `%LOCALAPPDATA%\solidstack-hosts-editor\backups\` (up to 20 timestamped `.bak` + `.meta.json` pairs; older backups are pruned automatically)
- **Security hardening:**
  - Enforces a strict Content Security Policy (CSP) in the WebView.
  - Invokes `ipconfig.exe` via its absolute `%SystemRoot%\System32\ipconfig.exe` path rather than `PATH` lookup.
  - Validates all host entries, comment/blank nodes, custom DNS endpoints, and backup identifiers on the Rust backend before performing file or network operations.

---

## Development & Testing

```powershell
# Frontend unit & integration tests (Vitest + Testing Library)
pnpm test

# Frontend type-check & production bundle
pnpm build

# Rust backend unit & integration tests (runs without UAC elevation)
cargo test --manifest-path src-tauri/Cargo.toml

# Rust lints
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

> [!TIP]
> `src-tauri/build.rs` embeds the UAC `requireAdministrator` manifest into the `solidstack-hosts-editor.exe` binary only, so `cargo test` runs cleanly from a normal non-elevated developer terminal.

---

## Tech Stack & Project Layout

- **Backend:** Rust (Edition 2024), Tauri v2, `ureq` (DoH HTTP client), `serde` / `serde_json`
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, Radix UI / Shadcn UI, CodeMirror 6

```text
src/                    # React + TypeScript frontend
  components/           # Table, menubar, CodeMirror editor, dialogs, UI primitives
  helpers/              # Pure filtering, validation, and document helpers
  hooks/                # Draft history, DNS lookup, cleanup, shortcuts, settings hooks
  services/             # Typed Tauri IPC wrappers
src-tauri/              # Rust + Tauri v2 backend
  src/
    hosts.rs            # Parser, serializer, validator, upsert, duplicate & conflict engine
    dns.rs              # DNS wire encoder/decoder, DoH (ureq) & UDP/TCP resolver
    backup.rs           # Timestamped backup creation, metadata, and 20-file rotation
    flusher.rs          # Windows ipconfig /flushdns runner
    service.rs          # Core AppService orchestrating I/O, settings, and lookups
    lib.rs              # Async/sync Tauri IPC command handlers
  tests/service_tests.rs
```

---

Created by **Faisal Indrawan** ([@isalindrawan](https://github.com/isalindrawan)).

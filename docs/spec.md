# Windows Hosts File Editor — Product & Technical Specification

## Problem Statement

Windows users who frequently manage domain-to-IP overrides in the Windows hosts file face a tedious, error-prone manual workflow:

- Editing the system hosts file requires elevated Administrator privileges and opening the file manually in a text editor from a deeply nested system directory.
- Manually toggling entries on or off with `#` prefixes, editing IPs, and cleaning up stale or duplicated mappings is tedious and easy to break syntactically.
- When mapping a domain to its real public IP (especially behind ISPs that intercept or poison standard DNS traffic), users currently have to open an external web tool such as `dnschecker.org`, choose a DNS server, copy the resolved IP, open the hosts file, check whether the domain already exists, update or append the line, save, and manually run `ipconfig /flushdns`.
- Over time, hosts files accumulate exact duplicate lines and conflicting entries where the same domain points to multiple outdated IPs, leading to unpredictable resolution behavior.

## Solution

Build a native-feeling Windows desktop application (powered by Tauri v2 + React + TypeScript) dedicated to managing Windows hosts files safely and efficiently:

- Launches elevated with Administrator privileges so the Windows system hosts file loads automatically on startup and saves cleanly without permission friction, while also supporting opening and saving arbitrary hosts files.
- Provides a synchronized **Table View** and **Raw Text View** that preserves existing comments, blank lines, and inline annotations, while breaking multi-hostname lines into individually manageable rows.
- Integrates **Add from URL** (both single and bulk) with built-in **DNS-over-HTTPS (DoH)** (default, bypassing ISP transparent DNS hijacking) and standard **UDP/TCP DNS** lookups against selectable preset or custom DNS servers—automatically extracting hostnames from full URLs, resolving IPv4 records, handling multi-IP choices cleanly, and offering one-click IP re-lookup on existing rows.
- Enforces intelligent **Add-or-Update** semantics (updating the IP and re-enabling if the domain already exists) alongside a **Duplicate & Conflict Removal** tool with a before-you-apply preview.
- Protects the system with pre-save syntax validation, automatic timestamped backups (up to 20 retained in local AppData with an in-app Restore dialog), automatic Windows DNS cache flushing (`ipconfig /flushdns`), Undo/Redo, and unsaved-changes protection.

## User Stories

### Startup, Elevation & File Management

1. As a Windows user, I want the application to request Administrator elevation automatically on launch via its Windows UAC manifest, so that I can edit and save the system hosts file immediately without manually choosing "Run as administrator."
2. As a Windows user, I want the application to automatically load the Windows system hosts file on startup, so that I can inspect and edit my active host mappings right away.
3. As a Windows user, I want all edits I make to stay in an unsaved editor draft until I click Save, so that I can review, undo, or discard my changes before modifying the file on disk.
4. As a Windows user, I want to see a clear unsaved-changes indicator whenever my draft differs from the file on disk, so that I always know whether my changes have been saved.
5. As a Windows user, I want a confirmation prompt if I try to close the app or open another file while unsaved changes exist, so that I never lose edits accidentally.
6. As a Windows user, I want to open any hosts-formatted file from disk via an Open dialog, so that I can inspect or edit backup copies, templates, or environment-specific hosts files.
7. As a Windows user, I want to save my current draft to a new location via Save As, so that I can export snapshots or maintain separate hosts profiles.
8. As a Windows user, I want the app to validate IP and hostname syntax before saving, so that malformed entries cannot corrupt my Windows hosts file.
9. As a Windows user, I want the app to automatically create a timestamped backup in the app's local AppData backup directory before overwriting a hosts file on Save, so that I can recover from mistakes without cluttering the Windows system directory.
10. As a Windows user, I want the app to retain up to the 20 most recent backups and automatically prune older ones, so that backup history stays useful without growing unbounded on disk.
11. As a Windows user, I want an in-app Restore Backup dialog that lists available timestamped backups and lets me restore one, so that I can roll back cleanly in a few clicks.
12. As a Windows user, I want the app to automatically flush the Windows DNS cache (`ipconfig /flushdns`) after saving the system hosts file, so that my changes take effect immediately.
13. As a Windows user, I want a persisted toggle to enable or disable automatic DNS flushing after Save (plus a manual Flush DNS button), so that I stay in control of when the OS DNS cache is cleared.

### Hosts File Parsing & Round-Trip Fidelity

14. As a Windows user, I want non-entry comments (such as the default Windows copyright/header comments), blank lines, and inline comments to be preserved when I save, so that my hosts file remains clean and readable.
15. As a Windows user, I want the app to accurately distinguish disabled host entries (commented lines containing a valid IP and hostname) from normal prose comments, so that real comments are never mistakenly shown as toggleable host entries.
16. As a Windows user, I want multi-hostname lines (such as `127.0.0.1 site-a.local site-b.local # dev`) to be split into individual domain rows in the table while preserving inline comments, so that I can edit, disable, update, or deduplicate each domain independently.

### Core Entry Management (Add, Edit, Delete, Enable, Disable)

17. As a Windows user, I want to manually add a host entry with an IP address, hostname, and optional inline comment, so that I can configure static mappings even without DNS lookup.
18. As a Windows user, I want to edit an existing entry's IP address, hostname, or inline comment, so that I can adjust mappings quickly without deleting and recreating rows.
19. As a Windows user, I want to disable (comment out) or enable (uncomment) any host entry with a single toggle, so that I can temporarily switch overrides off and back on without losing them.
20. As a Windows user, I want to delete any host entry from the draft, so that I can permanently remove obsolete mappings.
21. As a Windows user, I want adding a hostname that already exists in the hosts file (matched case-insensitively) to update its existing IP instead of adding a duplicate row, so that each hostname maintains a single clean mapping.
22. As a Windows user, I want adding a hostname whose existing entry is currently disabled (commented out) to update its IP and automatically enable (uncomment) it, so that adding a domain always results in an active mapping.

### Add from URL & DNS Lookup

23. As a Windows user, I want to paste a full URL (such as `https://Sub.Example.com/path?query=1`) or bare domain into "Add from URL" and have the app automatically extract the normalized hostname (`sub.example.com`), so that I do not have to manually strip protocols, paths, or query strings.
24. As a Windows user, I want to choose a DNS server from built-in presets (Cloudflare, Google, Quad9, AdGuard) or a custom DNS server before running a lookup, so that I can resolve domains using a trusted resolver of my choice.
25. As a Windows user, I want DNS-over-HTTPS (DoH) to be the default lookup protocol with an option to use standard UDP/TCP DNS (port 53), so that lookups bypass ISP transparent DNS hijacking while still supporting local or traditional DNS servers when needed.
26. As a Windows user, I want to add, manage, and persist custom DNS servers (both DoH URLs and UDP/TCP server addresses) and have the app remember my last selected DNS server, so that I do not have to reconfigure my preferred resolver on every launch.
27. As a Windows user, I want "Add from URL" to query IPv4 (`A`) records by default and immediately add or update the entry in my draft when exactly one IP is returned, so that the common case takes a single step.
28. As a Windows user, I want a quick IP selector whenever DNS returns multiple IPv4 addresses for a domain (with a fast option to choose the first IP), so that I can pick the exact IP I want without cluttering my hosts file with multiple conflicting records.
29. As a Windows user, I want clear error feedback when a DNS lookup fails (such as NXDOMAIN, timeout, or unreachable resolver) without altering my draft, so that I can retry or switch DNS servers easily.
30. As a Windows user, I want a Bulk Add from URL mode where I can paste multiple URLs (one per line) and resolve them in parallel against my chosen DNS server, so that I can add or refresh dozens of domains rapidly.
31. As a Windows user, I want the Bulk Add results list to automatically mark single-IP lookups as ready, pre-select the first IP with a dropdown picker for multi-IP results, and highlight failed lookups with Retry and Skip controls before a single "Apply All" click, so that I can handle partial failures and multi-IP domains smoothly in one pass.
32. As a Windows user, I want to see lookup metadata (TTL and DNS server used) for resolved entries, so that I have visibility into where an IP came from and how fresh it is.
33. As a Windows user, I want a "Re-lookup / Refresh IP" button directly on existing rows in the table, so that I can re-query a domain's current IP via my selected DNS server and update the row in place whenever an IP changes.

### Duplicate & Conflict Removal

34. As a Windows user, I want a Duplicate Removal action that removes exact duplicates (same IP and same hostname, case-insensitive), so that redundant lines are cleaned out effortlessly.
35. As a Windows user, I want Duplicate Removal to also consolidate hostname conflicts (same hostname with different IPs) by keeping the last (bottom-most) entry, so that outdated IPs are treated as superseded updates.
36. As a Windows user, I want Duplicate Removal to prioritize Active entries over Disabled entries—keeping the last active entry and removing disabled duplicates when both exist, or keeping the last disabled entry when all duplicates are disabled—so that commented leftovers never override active rules.
37. As a Windows user, I want a Preview Dialog before Duplicate Removal is applied showing exactly which entries will be removed or consolidated and which will be kept, so that I can verify cleanup changes with confidence.

### Editor Views, Filtering, Bulk Actions, Undo/Redo & Appearance

38. As a Windows user, I want to search across IP addresses, hostnames, and inline comments in real time, so that I can locate specific entries in large hosts files immediately.
39. As a Windows user, I want quick filter chips for All, Active, Disabled, and Duplicates & Conflicts (with counts), so that I can focus on specific subsets or spot issues at a glance.
40. As a Windows user, I want multi-select checkboxes on table rows to Enable, Disable, or Delete multiple entries in one bulk action, so that managing groups of entries is fast.
41. As a Windows user, I want to toggle between the structured Table View and a synchronized Raw Text View of the hosts file, so that I can inspect or directly edit raw text whenever needed without losing table synchronization.
42. As a Windows user, I want full Undo and Redo support for all draft changes (including individual edits, bulk actions, Add from URL, Duplicate Removal, and Raw Text edits) before saving, so that I can experiment safely and reverse mistakes instantaneously.
43. As a Windows user, I want an English UI that automatically follows my Windows Dark/Light theme preference with a manual theme toggle, so that the application feels native and comfortable in any lighting condition.

## Implementation Decisions

### Overall Architecture & Module Boundaries

- **Runtime Split**:
  - **Rust Backend (Tauri Core)**: Owns all authoritative hosts file parsing/serialization, validation, Add/Update and Duplicate Removal domain logic, filesystem I/O, backup rotation & restore, local settings persistence, DNS resolution (DoH and UDP/TCP), and OS DNS cache flushing.
  - **React/TypeScript Frontend**: Owns presentation state, draft management, Undo/Redo history stack, Table View / Raw Text View synchronization, search/filter/selection UI, dialogs (Add Manual, Add from URL Single & Bulk, Multi-IP Picker, Duplicate Removal Preview, Restore Backup, DNS Settings, Unsaved Changes), and theme management.
- **Windows Elevation**:
  - Embed an application manifest declaring `requestedExecutionLevel level="requireAdministrator"` in the Windows build pipeline so the compiled executable always prompts for UAC elevation on launch.

### Backend Modules & Contracts

- **Hosts Document Model & Parser/Serializer Module**:
  - Represents a hosts file as an ordered sequence of typed document nodes:
    - `Blank` (preserves empty/whitespace lines)
    - `Comment` (preserves prose/header comments verbatim)
    - `Entry` (structured record with stable client ID, `enabled: boolean`, `ip: string`, `hostname: string`, `comment: Option<string>`, plus optional ephemeral UI/lookup metadata like `lastLookup: Option<{ ttl: u32, serverName: string, resolvedAt: string }>`)
  - **Disabled Entry Detection**: A `#`-prefixed line is parsed as a disabled `Entry` if and only if stripping leading whitespace and a single leading `#` (plus optional whitespace after `#`) yields a valid IPv4/IPv6 token followed by at least one valid hostname token (and optional `# inline comment`). Otherwise it is preserved verbatim as a `Comment`.
  - **Multi-Hostname Splitting**: An active or disabled line with multiple hostnames (e.g. `127.0.0.1 a.com b.com # dev`) expands during parsing into separate consecutive `Entry` nodes—one per hostname—each carrying the same IP, enabled state, and inline comment.
  - **Round-Trip Serialization**: Reconstructs lines in exact document order, emitting `Blank` and `Comment` nodes verbatim, active `Entry` nodes as `<ip>\t<hostname>` (plus ` # <comment>` if present), and disabled `Entry` nodes as `# <ip>\t<hostname>` (plus ` # <comment>` if present), preserving Windows CRLF (`\r\n`) line endings consistently.
  - **Pre-Save Validation**: Validates every `Entry` (active and disabled) for valid IPv4/IPv6 syntax and valid RFC-style hostname characters/labels before writing to disk; blocks Save and returns structured per-entry validation errors if invalid.

- **Add/Update & Deduplication Domain Module**:
  - **Hostname Normalization**: Extracts the hostname from full URLs (supporting `http://`, `https://`, scheme-less URLs with paths/ports/queries/fragments, and bare domains), trims trailing dots/whitespace, and normalizes to lowercase for all comparisons.
  - **Upsert (Add/Update) Semantics**:
    - Searches existing `Entry` nodes for case-insensitive hostname matches.
    - If no match exists: appends a new active `Entry`.
    - If one match exists: updates its `ip` (and comment if supplied) and sets `enabled = true` (auto-enabling if it was disabled).
    - If multiple pre-existing entries match that hostname (e.g., from an uncleaned imported file): updates the target entry (preferring the last active match, otherwise the last disabled match), sets `enabled = true`, and removes the stale duplicate matches for that hostname so the add/update produces an unambiguous active mapping.
  - **Duplicate & Conflict Removal Analysis (Pure Preview + Apply)**:
    - Groups `Entry` nodes by lowercase hostname (ignoring `Blank` and `Comment` nodes).
    - For any hostname group with count > 1:
      - Selects the single survivor: if the group contains at least one active entry, the **last (bottom-most) active entry** survives; otherwise, the **last (bottom-most) disabled entry** survives.
      - Classifies each removed entry as either an **Exact Duplicate** (same IP & hostname as survivor) or a **Conflict / Superseded IP** (same hostname, different IP) or **Disabled Shadow** (disabled copy superseded by an active survivor).
    - Returns a structured `DedupPreview` (list of removal/consolidation actions with kept vs removed entries and counts) so the UI renders the confirmation preview before applying.

- **DNS Resolution Module**:
  - Implements two transport backends behind a unified resolver interface:
    - **DNS-over-HTTPS (DoH)** (default): Sends `A` record queries via HTTPS (RFC 8484 wire format or JSON API where supported, preferring RFC 8484 DNS wire format over `application/dns-message` so any standard DoH endpoint works uniformly, including custom servers).
    - **Standard DNS (UDP/TCP port 53)**: Sends direct DNS `A` record queries to the specified server IP/port (default port 53) with TCP fallback on truncation and sensible timeouts.
  - **Built-in Presets**:
    - Cloudflare (DoH `https://cloudflare-dns.com/dns-query` & UDP/TCP `1.1.1.1:53`)
    - Google (DoH `https://dns.google/dns-query` & UDP/TCP `8.8.8.8:53`)
    - Quad9 (DoH `https://dns.quad9.net/dns-query` & UDP/TCP `9.9.9.9:53`)
    - AdGuard (DoH `https://dns.adguard-dns.com/dns-query` & UDP/TCP `94.140.14.14:53`)
  - **Custom Servers**: User-defined entries with display name, protocol (`doh` or `udp_tcp`), and endpoint (URL or `ip[:port]`).
  - **Result Shape**: Returns `{ input, hostname, records: [{ ip, ttl }], serverId, serverName, error: Option<string> }`.
  - **Bulk Parallel Lookup**: Resolves unique extracted hostnames concurrently with bounded concurrency (e.g., up to 8–10 in-flight queries) while preserving input order in the returned batch result.

- **Storage, Backup, Settings & OS Integration Module**:
  - **File Operations**: Reads/writes the Windows system hosts file or any user-chosen path. Performs atomic-style safe write (write temp file / flush / replace, with direct fallback if Windows permissions on `System32\drivers\etc` restrict rename across paths) after creating a backup.
  - **Backup Manager**:
    - Stores backups under the app's local AppData backups directory with sortable UTC/local timestamp filenames (e.g., `hosts-YYYYMMDD-HHMMSS-mmm.bak`) plus metadata (original source path, timestamp, byte size).
    - Before overwriting an existing target file on Save, copies the current on-disk file into the backups directory and prunes backups beyond the 20 newest files.
    - Supports listing backups and reading/restoring a selected backup.
  - **Local Settings Store**:
    - Persists a JSON configuration file in local AppData containing: `selectedDnsServerId`, `customDnsServers[]`, `autoFlushDns` (default `true`), and `theme` (`"system" | "light" | "dark"`, default `"system"`).
  - **DNS Cache Flusher**:
    - Executes `ipconfig /flushdns` silently (hidden console window on Windows) and surfaces success or failure status back to the UI.
    - Triggered automatically after Save when `autoFlushDns` is enabled and the saved target is the Windows system hosts file (and available anytime via a manual button).

- **Tauri IPC Command Surface**:
  - `load_hosts(path?: string)` -> returns parsed document, raw text, resolved file path, and whether it is the system hosts file.
  - `parse_raw_hosts(raw_text: string)` -> parses Raw Text View edits back into the structured document (plus any syntax warnings).
  - `serialize_hosts(document)` -> serializes structured document to raw text for Raw Text View sync and validation.
  - `save_hosts(path: string, document, flush_dns: boolean)` -> validates, backs up existing file, writes atomically, optionally runs DNS flush, returns updated status and flush output.
  - `preview_deduplication(document)` -> computes `DedupPreview` without mutating state.
  - `lookup_dns_single(input: string, server)` -> extracts hostname and resolves IPv4 `A` records with TTL.
  - `lookup_dns_bulk(inputs: string[], server)` -> extracts hostnames and resolves all in parallel.
  - `list_backups()` / `read_backup(backup_id: string)` / `restore_backup(backup_id: string)` -> manages backup history and restore.
  - `flush_dns()` -> manual Windows DNS cache flush.
  - `load_settings()` / `save_settings(settings)` -> persists DNS server selection, custom servers, auto-flush toggle, and theme.

### Frontend Interaction & State Decisions

- **Single Draft State + Undo/Redo History**:
  - Maintain a clean undo/redo stack (`past`, `present`, `future`) over the current document snapshot. Every atomic user action (single edit, toggle, delete, manual add, Add from URL apply, bulk apply, Re-lookup apply, Duplicate Removal apply, multi-select bulk action, Raw Text commit) pushes one reversible state transition, and marks the document dirty relative to the last saved snapshot.
- **Table View ↔ Raw Text View Sync**:
  - Switching from Table View to Raw Text View serializes the current draft via the backend serializer.
  - Switching from Raw Text View back to Table View (or saving from Raw Text View) parses the raw text via the backend parser; if there are syntax errors on active lines, clearly highlight them before allowing Save.
- **Search, Filters & Conflict Highlighting**:
  - Live filter chips: `All`, `Active`, `Disabled`, `Duplicates & Conflicts` (computed from the current draft so duplicate/conflict badges update immediately as the user edits).
  - Search filters rows across `ip`, `hostname`, and `comment` (case-insensitive substring match).
- **Single vs Bulk Add from URL Flows**:
  - **Single**: User enters URL, selects DNS server (defaulting to last used), clicks Lookup. If 1 IP returns, immediately applies upsert to draft and shows a confirmation toast (indicating Added vs Updated/Re-enabled + TTL). If >1 IP returns, opens compact IP picker with a one-click "Use First IP" option.
  - **Bulk**: User switches to Bulk tab/mode, pastes multi-line URLs, clicks Lookup All. Displays batch results table: 1-IP items checked and ready; >1-IP items default to IP #1 with an inline dropdown to switch IPs; failed items marked red with per-row Retry and Skip controls. Clicking "Apply All" upserts all ready items in a single Undo-able transaction.
- **Window Close Guard**:
  - Intercept window close events via Tauri's window close handler when unsaved changes exist, showing a Save / Discard / Cancel confirmation dialog.

## Testing Decisions

### What Makes a Good Test Here

- Tests must verify **external observable behavior** (file contents read/written, parsed/serialized output, upsert & deduplication outcomes, backup rotation, DNS lookup responses/errors, and user-visible UI states/interactions), never internal implementation details such as private helper functions, internal React state shapes, or exact internal module wiring.
- Prefer real temp files and real parsing/serialization over mocked filesystems; mock only non-deterministic external world boundaries (network DNS queries and OS `ipconfig /flushdns` execution).

### Test Seams & Modules Under Test

1. **Frontend Seam — Tauri IPC (`invoke`) via Vitest + React Testing Library + `@tauri-apps/api/mocks` (`mockIPC`)**:
   - Mounts the top-level application UI and drives all user workflows through accessible roles, labels, and button/input interactions while stubbing only Tauri IPC responses at the `invoke` boundary.
   - Covers: startup auto-load, unsaved changes indicator & confirmation prompts, Table View ↔ Raw Text View synchronization, manual Add/Edit/Delete/Enable/Disable, Single & Bulk Add from URL (single IP auto-apply, multi-IP picker, bulk dropdown & retry/skip, Re-lookup IP), Duplicate Removal preview & apply, search & quick filters (including Duplicates & Conflicts), multi-select bulk actions, Undo/Redo, Backup Restore dialog, DNS settings persistence, and Dark/Light theme switching.

2. **Backend Seam — Rust Application Service Layer (just below `#[tauri::command]` wrappers)**:
   - Exercises all backend behavior through the highest-level service entry points using real temporary directories (`tempdir`) for hosts files, backup storage (including verifying 20-backup rotation and restore), and settings JSON persistence.
   - Injects only two thin external-world boundary traits at the top of the service:
     - **DNS Resolver Seam**: Deterministic test double returning controlled single-IP, multi-IP (with TTL), partial-failure bulk, timeout, and NXDOMAIN outcomes for both DoH and UDP/TCP flows.
     - **DNS Flusher Seam**: Deterministic test double recording whether `ipconfig /flushdns` was invoked (respecting the auto-flush toggle, system-vs-custom file distinction, and error surfacing) without mutating the real Windows DNS cache.
   - Covers: hosts parsing/round-trip preservation (comments, blank lines, inline comments, disabled-entry vs prose-comment disambiguation, multi-hostname splitting), pre-save IP/hostname validation, case-insensitive URL hostname extraction, upsert rules (new, update active, update & auto-enable disabled, multi-match cleanup), duplicate & conflict removal rules (exact duplicates, last-wins conflict consolidation, active-over-disabled priority, disabled-only last-wins), backup creation/pruning/restore, and settings persistence.

### Prior Art

- There is no existing test suite or prior testing art in this repository yet (the repository currently contains only the initial Tauri v2 + React + TypeScript scaffold). Setting up Vitest + React Testing Library (`@tauri-apps/api/mocks`) on the frontend and `cargo test` with `tempfile` on the Rust backend will establish the project's testing foundation.

## Out of Scope

- Non-Windows operating systems (macOS and Linux hosts file management, sudo/polkit elevation, and OS-specific DNS flush commands).
- Running the app in an unprivileged / read-only mode with on-demand runtime UAC elevation (elevation is handled up front via the Windows UAC manifest).
- Automatic IPv6 (`AAAA` record) DNS lookup or multi-record DNS inspection (`CNAME`, `MX`, `TXT`, `NS`, etc.)—DNS lookup targets IPv4 (`A` records) by default, though existing IPv6 entries in a hosts file remain valid and editable.
- Scraping or calling external third-party web pages/APIs such as `dnschecker.org` directly (DNS queries are executed natively via DoH and standard UDP/TCP DNS).
- Cloud sync, multi-profile automatic switching schedulers, or system tray background daemon operation.
- Automatic `www.` variant expansion (domains such as `example.com` and `www.example.com` are treated as distinct hostnames).

## Further Notes

- **Why DoH is Default**: In regions where ISPs deploy transparent DNS proxies on UDP port 53, standard UDP queries to `1.1.1.1` or `8.8.8.8` can be silently intercepted and return ISP block/redirect IPs. Defaulting to DNS-over-HTTPS ensures users obtain authentic public IPs directly from their chosen resolver, while UDP/TCP remains available for corporate/LAN DNS servers.
- **Development vs Production UAC**: Embedding `requireAdministrator` in the Windows manifest causes `cargo tauri dev` or the built binary to trigger a UAC prompt on launch; developers running `pnpm tauri dev` from a non-elevated terminal should be aware that Windows may require an elevated terminal or UAC approval when launching the debug binary.
- **Multi-Hostname Normalization Note**: Because multi-hostname lines are split into one row per domain for granular editing, disabling, updating, and deduplication, saving a file that originally contained a multi-hostname line will serialize those entries as individual single-hostname lines while keeping their inline comments intact.

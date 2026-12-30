# Host Editor v2 Redesign — Design Specification

Date: 2026-12-30
Status: Draft (pending review)

## 1. Intent & Why

Windows Hosts Editor currently works for basic editing, but managing large `hosts` files has friction in four areas:
1. **Duplicate vs Conflict ambiguity**: Exact duplicates and conflicting IPs for the same hostname are lumped into a single filter chip and a single destructive cleanup action. Users cannot clean safe exact duplicates without also silently dropping conflicting IPs, nor can they choose which IP to keep when a hostname has conflicting entries.
2. **Missing safe file operations**: Backups are only created automatically on Save (no manual backup trigger), and `Open` / `Save As` switch the active file path rather than importing entries into or exporting a copy from the active system hosts file.
3. **Dated, cluttered UI**: Eleven flat buttons sit in the header using hand-written CSS, and table pagination only offers Previous/Next without numbered pages.
4. **Basic Text View**: Raw text editing uses a plain `<textarea>` with no line numbers, syntax highlighting, or inline error markers.

This redesign makes large hosts file management safer, clearer, and closer to a modern desktop utility by separating duplicate and conflict workflows, adding manual backup/import/export, migrating the entire UI to **shadcn/ui** with a **Menubar** + **Quick Action Bar** + **numbered pagination**, and upgrading Text View to **CodeMirror 6**.

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- **Separate Duplicate and Conflict detection, filtering, and actions**:
  - **Duplicate**: Identical `(ip, normalized_hostname)` pair (exact same IP + exact same hostname including subdomain, case-insensitive, ignoring trailing dots). Entries sharing an IP with *different* hostnames/subdomains (e.g., `172.67.147.43 en.example.com` and `172.67.147.43 www.example.com`) are valid and NOT duplicates.
  - **Conflict**: Two or more *distinct* IPs of the **same IP family** (IPv4 vs IPv4, or IPv6 vs IPv6) mapped to the exact same normalized hostname (including subdomain). Dual-stack pairs (one IPv4 + one IPv6 for the same hostname, e.g., `127.0.0.1 localhost` and `::1 localhost`) are valid and NOT conflicts. Different subdomains with different IPs are valid and NOT conflicts.
  - An entry belonging to a hostname that has *both* an exact duplicate pair and a conflicting IP is properly identified for both (e.g., appears in both filters / handled independently by each action).
  - Separate quick filter chips: **All**, **Active**, **Disabled**, **Duplicates**, **Conflicts**.
  - Separate actions: **Remove Duplicates** (auto-keeps 1 survivor per identical `(ip, hostname)` pair, preferring an active entry if mixed active/disabled, with preview dialog) and **Resolve Conflicts** (interactive preview dialog listing each conflicting `(hostname, ipFamily)` group with all competing IPs plus a **Skip / Keep all** option per group, defaulting to the last active entry).
- **Export hosts file**: Write the serialized current editor document to a user-chosen file path via a native Save dialog **without** changing the currently active file path, without triggering auto-backup on the destination, and without flushing DNS.
- **Manual Backup**: Create a backup snapshot of the active hosts file on demand using the existing backup system (`BackupManager`), immediately visible in **Restore Backup**, with a confirmation banner.
- **Import hosts file**: Open a native file picker to read another hosts file, parse its entries, and present an **Import dialog** showing the filename and parsed entry count (plus any syntax warnings) letting the user choose **Merge (append)** or **Replace**. The active file path remains unchanged, and the document is marked unsaved so the user can review/dedup before saving.
- **Full shadcn/ui migration**: Replace all custom HTML/CSS UI components across the entire app (header, table, search, filter chips, badges, dialogs, alerts/banners, forms, selects, checkboxes, buttons, pagination, Bulk URL panel, DNS Servers dialog) with **shadcn/ui** components styled with Tailwind CSS v4 and **Lucide (`lucide-react`)** icons, preserving Light / Dark / System theme support.
- **Menubar + Quick Action Bar**:
  - Replace the flat header button row with a shadcn/ui **Menubar** (`File`, `Edit`, `Entries`, `DNS`, `View`) containing all app actions, keyboard shortcuts, and toggles.
  - Add a compact **Quick Action Bar** with Lucide icons directly beneath the Menubar for frequent 1-click actions: **Save**, **Backup**, **Import**, **Export**, **Add Entry**, **Add from URL**, **Flush DNS**, and **Undo / Redo**.
- **Numbered Pagination**: Upgrade the table footer pagination (and reuse/keep consistent pagination in large preview dialogs if needed) to shadcn/ui **Pagination** with Previous, numbered page buttons with ellipsis (`< 1 2 3 ... 10 >`), and Next.
- **CodeMirror 6 Text View**: Replace the plain `<textarea>` in Text View with **CodeMirror 6**, providing line numbers, custom `hosts`-file syntax highlighting (IP addresses, hostnames, comments/disabled lines), and inline syntax error highlighting synced with `parse_raw_hosts`.

### Non-Goals
- Rich-text / HTML formatting in Text View (Windows `hosts` files are strictly plain text; the user explicitly opted for CodeMirror 6 over Quill.js).
- Changing the underlying `hosts` file format, Windows elevation manifest, DNS lookup protocols (DoH / UDP-TCP), or backup retention cap (`MAX_BACKUPS = 20`).
- Adding cloud sync, profiles/presets switching, or remote blocklist subscriptions.

### Anti-Goals
- **Silent data loss on Import or Conflict resolution**: Import must never overwrite the disk file immediately, and Resolve Conflicts must never silently discard a competing IP without showing the user what is kept and allowing them to pick.
- **Broken active-file state on Export/Import**: Exporting or importing must never accidentally point `Save` at the exported/imported file instead of the active Windows system hosts file.
- **Regression in existing features**: All existing capabilities (inline edit, bulk enable/disable/delete, Undo/Redo, Ctrl+S/Ctrl+Z/Ctrl+Y, unsaved-changes guard on close/open/restore, single & bulk DNS lookup, custom DNS servers, auto-flush DNS, backup rotation & restore, validation guard) must continue to work cleanly.

## 3. Constraints

- **Stack**: Tauri v2, Rust backend (`src-tauri`), React 19, TypeScript 6, Vite 8, Vitest 5 + Testing Library (`jsdom`).
- **Styling**: Tailwind CSS v4 (`@tailwindcss/vite`) + shadcn/ui (Radix UI primitives + `class-variance-authority` + `clsx` + `tailwind-merge`) + `lucide-react`. Theme switching (`system`, `light`, `dark`) must sync with Tailwind's dark class (`dark` class on `<html>`) as well as CodeMirror's light/dark theme.
- **Existing Tauri plugins**: `@tauri-apps/plugin-dialog` is already installed and used for native `open` and `save` dialogs.
- **Hosts file semantics**:
  - Hostnames are normalized via `trim().trim_end_matches('.').to_ascii_lowercase()`.
  - IP comparison trims whitespace and compares case-insensitively (for IPv6) or canonical form.
  - Exporting validates the document (or serializes valid nodes) and writes plain CRLF hosts text.
- **Testing**: Rust unit/integration tests (`cargo test`) and frontend Vitest tests (`pnpm test`) must pass; existing test coverage should be updated and expanded for all new behaviors.

## 4. Approaches Considered

### Approach A — Modular component refactor alongside shadcn/ui migration (Selected)
Install Tailwind v4, shadcn/ui, `lucide-react`, and CodeMirror 6; add clean Rust commands (`export_hosts`, `create_backup`, `read_hosts_for_import`, `preview_duplicates`, `preview_conflicts`); and split the monolithic `src/App.tsx` (~2,750 lines) into focused feature components under `src/components/` (`AppMenubar`, `QuickActionBar`, `HostsTable` with numbered pagination, `HostsCodeEditor`, `RemoveDuplicatesDialog`, `ResolveConflictsDialog`, `ImportDialog`, `RestoreBackupDialog`, `AddEntryDialog`, `AddFromUrlDialog`, `DnsServersDialog`, etc.).
- **Trade-offs**: Touches more files up front, but avoids building new UI twice and leaves a clean, maintainable, testable architecture.

### Approach B — Phased: logic first in legacy CSS, then UI migration
Implement split duplicate/conflict logic, export/backup/import, and numbered pagination inside the existing `App.tsx` and `App.css`, verify all tests pass, then migrate everything to shadcn/ui, Menubar, and CodeMirror 6.
- **Trade-offs**: Isolates logic risk from visual risk, but requires building new dialogs (Import, Resolve Conflicts, Pagination) twice—once in legacy CSS and once in shadcn/ui.

### Approach C — In-place migration inside `App.tsx`
Swap in shadcn/ui, Menubar, CodeMirror 6, and new features directly inside `src/App.tsx` without extracting components.
- **Trade-offs**: Fewer new files, but bloats `App.tsx` past 3,500 lines and makes future maintenance and testing significantly harder.

**Decision**: **Approach A** was selected by the user.

## 5. Detailed Design (User Decisions & Architecture)

### 5.1 Duplicate & Conflict Logic (Backend + Frontend)

#### Classification Rules
For a list of `HostEntry` items:
- Let `normHost = normalizeHostname(entry.hostname)` and `normIp = entry.ip.trim().toLowerCase()`.
- **Duplicate**: A `(normIp, normHost)` pair appears **2 or more times** in the document. Every entry with that `(normIp, normHost)` pair has the `duplicate` flag.
  - Same IP with *different* `normHost` (including different subdomains) is NOT a duplicate.
- **Conflict**: A `(normHost, ipFamily)` pair (where `ipFamily` is `ipv4` or `ipv6`; invalid/unparseable IPs fall back to an `other` family) appears with **2 or more distinct `normIp` values** in the document. Every entry in that `(normHost, ipFamily)` group has the `conflict` flag.
  - Dual-stack pairs (e.g., `127.0.0.1 localhost` + `::1 localhost`) have different `ipFamily` values and are NOT conflicts.
  - Different subdomains (e.g., `en.example.com` vs `www.example.com`) have different `normHost` values and are NOT conflicts.
- Note: An entry can be flagged as **both** `duplicate` and `conflict` simultaneously (e.g., `1.1.1.1 a.com`, `1.1.1.1 a.com`, `2.2.2.2 a.com` -> the two `1.1.1.1 a.com` entries are duplicates *and* all three are in conflict).
  - In the table row, show both badges if both apply (or the matching badge(s)).
  - Filter chip **Duplicates** matches all entries flagged `duplicate`.
  - Filter chip **Conflicts** matches all entries flagged `conflict`.

#### Separate Actions
1. **Remove Duplicates** (`preview_duplicates` in Rust):
   - Groups entries by `(normIp, normHost)`.
   - For each group with count >= 2:
     - Survivor: last **enabled** entry in that group; if all are disabled, the last entry in that group.
     - Removed: all other entries in that group (reasons: `exact_duplicate` or `disabled_shadow`).
   - Does **not** remove entries with different IPs for the same hostname (conflicts are untouched).
   - Opens **Remove Duplicates Dialog** showing each `(ip, hostname)` group, which entry is kept, and which are removed, with Confirm button (commits to undoable document history).

2. **Resolve Conflicts** (`preview_conflicts` in Rust):
   - Groups entries by `(normHost, ipFamily)` where distinct `normIp` count >= 2.
   - For each conflicting `(normHost, ipFamily)` group, collects the distinct competing IP options (for each IP, showing the representative entry—preferring enabled—and count if multiple entries share that IP).
   - Default selection per group: the IP of the last **enabled** entry in that group (or the last entry if all are disabled).
   - Opens **Resolve Conflicts Dialog**:
     - Paginated list of conflicting groups (e.g., 50 per page if very large).
     - Each group card displays radio options for each competing IP (with status badge, IP, and comment) **plus a "Skip / Keep all" option** so the user can leave selected conflicts untouched, pre-selected to the default winner.
     - User can change the chosen IP or select "Skip / Keep all" for any group, then click **Resolve Conflicts** to apply.
     - Applying keeps the chosen IP's survivor entry for each non-skipped group (removing all other entries in that `(normHost, ipFamily)` group so each resolved group cleanly results in 1 unambiguous mapping), leaves skipped groups completely untouched, and shows the exact live removal count in the button label.
     - Commits as a single undoable step in document history.

### 5.2 Export, Manual Backup, and Import

#### Export Hosts File
- Backend command: `export_hosts(path: String, document: HostsDocument) -> Result<String, SaveError>`
  - Validates the document with `validate_document` (returns `SaveError::Validation` if invalid).
  - Serializes via `serialize_hosts` and writes safely via `write_file_safely`.
  - Does **not** create an automatic backup of the destination, does **not** flush DNS, and does **not** alter `fileMeta.path` on the frontend.
- Frontend flow:
  - If currently in Text View with raw edits, syncs raw text to document first (blocking with syntax errors if malformed).
  - Opens native Save dialog (`title: "Export Hosts File"`, default filename e.g. `hosts.txt` or `hosts`).
  - Calls `export_hosts` and shows a success feedback banner with the exported path.

#### Manual Backup
- Backend command: `create_backup(path: String) -> Result<BackupEntry, String>`
  - Calls `self.backup_manager().create_backup(&PathBuf::from(path))`.
  - Returns an error if the source file does not exist.
- Frontend flow:
  - Triggered from Menubar (`File -> Backup Now`) or Quick Action Bar (`Backup` button).
  - Calls `create_backup` for `fileMeta.path` (backing up the active file on disk).
  - Shows a success notice banner with the backup timestamp/ID (e.g. `Backup created: hosts-...`).
  - **Note on unsaved edits**: If the user has unsaved edits in memory, the manual backup backs up the current file on disk (which is what's safe to restore to before saving); the notice can clearly indicate the on-disk file was backed up.

#### Import Hosts File
- Backend command: `read_hosts_for_import(path: String) -> Result<ImportHostsPreview, String>`
  - Reads the file at `path` and parses it with dedicated import parsing (based on `parse_raw_hosts` rules) that **drops malformed lines** from the returned `HostsDocument` instead of preserving them as unprefixed `HostsNode::Comment` nodes, while collecting them in `errors: Vec<RawSyntaxError>` *(our call: prevents malformed lines in an external file from corrupting the active hosts file or failing subsequent Text View parses)*.
  - Returns `{ path, document, entryCount, errors }` (where `errors` lists any malformed lines that were skipped).
- Frontend flow:
  - If in Text View with unsynced raw edits, syncs raw text first.
  - Opens native Open dialog (`title: "Import Hosts File"`).
  - Calls `read_hosts_for_import(selectedPath)`.
  - Opens **Import Dialog** displaying:
    - Source file path/name and number of host entries found (plus a warning list if any malformed lines were skipped).
    - Two clear mode choices (or action buttons):
      1. **Merge (Append)**: Appends imported nodes (with freshly assigned unique entry IDs so they never collide with existing `entry-N` IDs) to the end of the current `HostsDocument`.
      2. **Replace**: Replaces `history.present` with the imported `HostsDocument` (keeping `fileMeta.path` and `fileMeta.isSystemHosts` unchanged).
  - Both modes commit through `commitDocument` (so they are undoable via Ctrl+Z and mark the document as having unsaved changes without writing to disk).

### 5.3 UI Architecture: shadcn/ui, Menubar, Quick Action Bar, Pagination

#### Header & Navigation
1. **Top Row — Menubar + File Status**:
   - Left: shadcn/ui `Menubar` with Lucide icons on menu items and keyboard shortcut hints (`MenubarShortcut`):
     - **File**: Open (`Ctrl+O`), Save (`Ctrl+S`), Save As, separator, Import, Export, separator, Backup Now, Restore Backup
     - **Edit**: Undo (`Ctrl+Z`), Redo (`Ctrl+Y`)
     - **Entries**: Add Entry, Add from URL, separator, Remove Duplicates, Resolve Conflicts
     - **DNS**: Flush DNS, Checkbox item: Auto-flush DNS on Save, separator, DNS Servers
     - **View**: Radio items: Table View / Text View, separator, Theme submenu (System / Light / Dark)
   - Right: Active file path (truncated with full-path tooltip), `System` badge (if system hosts), `Unsaved` badge (if dirty), and entry count badge.

2. **Second Row — Quick Action Bar**:
   - Compact horizontal toolbar with shadcn/ui `Button` (`variant="outline"` or `"default"`, `size="sm"`) and Lucide icons:
     - **Save** (primary when dirty)
     - **Backup**
     - **Import**
     - **Export**
     - vertical `Separator`
     - **Add Entry**
     - **Add from URL**
     - **Flush DNS**
     - vertical `Separator`
     - **Undo** / **Redo**
   - Right side of Quick Action Bar (or view bar): compact **Table View / Text View** segmented toggle (`Tabs` or toggle buttons) for 1-click view switching.

#### Table View & Numbered Pagination
- Search `Input` (with search icon) + 5 filter buttons/chips with counts:
  - `All (N)` · `Active (N)` · `Disabled (N)` · `Duplicates (N)` · `Conflicts (N)`
- Bulk selection bar (when rows are selected): Enable, Disable, Delete, Clear (shadcn `Button`s).
- shadcn/ui `Table` with checkboxes, status toggle `Badge`/`Button`, inline edit `Input`s, duplicate & conflict `Badge`s, and row action buttons with Lucide icons (Re-lookup, Edit, Delete).
- Bottom pagination bar:
  - Left: `Showing X–Y of Z`
  - Right: shadcn/ui `Pagination` with `PaginationPrevious`, numbered `PaginationLink` buttons with `PaginationEllipsis` for large page counts (e.g. `1 ... 4 5 6 ... 12`), and `PaginationNext`.

#### Dialogs (all shadcn/ui `Dialog`)
- Add Entry Dialog
- Add from URL Dialog (Single & Bulk tabs using shadcn `Tabs`)
- IP Picker Dialog
- Manage DNS Servers Dialog
- Remove Duplicates Preview Dialog
- Resolve Conflicts Interactive Dialog (with radio selection per hostname)
- Import Hosts Dialog (Merge vs Replace)
- Restore Backup Dialog
- Unsaved Changes Alert/Dialog

### 5.4 Text View — CodeMirror 6

- Replace `<textarea>` in Text View with a dedicated `HostsCodeEditor` component powered by **CodeMirror 6** (`@codemirror/view`, `@codemirror/state`, `@codemirror/language`, `@codemirror/commands`, `@codemirror/search`).
- Features:
  - Line numbers gutter and active line highlight.
  - Custom lightweight StreamLanguage / syntax highlighter for Windows `hosts` syntax:
    - Comment lines (`# ...`) and disabled entries (`# IP host`) styled distinctly.
    - IPv4 / IPv6 addresses highlighted as numbers/atoms.
    - Hostnames highlighted as strings/identifiers.
    - Inline `# comments` highlighted as comments.
  - Theme synced with the app's resolved theme (`light` / `dark`).
  - Inline error highlighting / gutter markers when `rawSyntaxErrors` are returned by `parse_raw_hosts` on Save or switching back to Table View.
  - Bidirectional sync contract preserved: switching Table -> Text serializes `history.present`; switching Text -> Table or Saving parses via `parse_raw_hosts` and blocks with syntax errors if malformed.

## 6. What Is Left to the Builder

- Exact shadcn/ui component installation steps, Tailwind v4 CSS theme variables (neutral/slate palette), and `components.json` configuration.
- Exact Lucide icon choices for each menu item and quick-action button.
- Exact page-number windowing algorithm for numbered pagination ellipsis (e.g., always show first, last, current ± 1).
- Exact CodeMirror 6 extension composition and Vitest/jsdom test mock or wrapper strategy for CodeMirror if jsdom lacks layout APIs (`getClientRects`, etc.).
- Internal file/folder layout under `src/components/` and `src/lib/`.
- Updating and expanding Rust tests (`src-tauri/tests/service_tests.rs`, unit tests in `hosts.rs`) and Vitest tests (`src/App.test.tsx` + new unit tests for `entryFilters.ts` and new dialogs).

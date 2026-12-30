# Host Editor v2 Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign Windows Hosts Editor with separated Duplicate vs Conflict filters and actions (including interactive conflict IP selection), Export/Manual Backup/Import (Merge or Replace), full shadcn/ui migration with Menubar + Quick Action Bar + numbered pagination, and a CodeMirror 6 Text View.

**Architecture:** Extend the Tauri Rust backend (`hosts.rs`, `service.rs`, `lib.rs`) with dedicated duplicate preview, IP-family-aware conflict preview/resolution, export, manual backup, and import-parse commands. On the frontend, install Tailwind CSS v4, shadcn/ui primitives, Lucide icons, and CodeMirror 6, and decompose the monolithic `src/App.tsx` into modular components (`AppMenubar`, `QuickActionBar`, `HostsTable`, `HostsCodeEditor`, and focused shadcn `Dialog` components).

**Tech Stack:** Tauri v2, Rust, React 19, TypeScript 6, Vite 8, Tailwind CSS v4 (`@tailwindcss/vite`), shadcn/ui (Radix UI primitives), `lucide-react`, CodeMirror 6 (`@codemirror/view`, `@codemirror/state`, `@codemirror/language`, `@codemirror/commands`, `@codemirror/search`), Vitest 5 + Testing Library (`jsdom`).

**Spec:** `docs/superpowers/specs/2026-12-30-host-editor-v2-redesign-design.md`

## Global Constraints

- Platform: Windows PowerShell 5.1 (`;` instead of `&&` when running shell commands on Windows).
- Stack floors: React `^19.1.0`, TypeScript `~6.0.3`, Vite `^8.0.16`, Vitest `^5.1.2`, Tauri `v2`, `@tauri-apps/plugin-dialog` `^2.9.0`.
- Hostname normalization: `trim().trim_end_matches('.').to_ascii_lowercase()`.
- Duplicate rule: identical `(canonicalIp, normalizedHostname)` appearing 2+ times. Same IP with different hostnames/subdomains is valid and NOT a duplicate.
- Conflict rule: 2+ distinct `canonicalIp` values of the **same IP family** (`ipv4` vs `ipv4`, or `ipv6` vs `ipv6`) for the exact same `normalizedHostname` (including subdomain). Dual-stack `127.0.0.1 localhost` + `::1 localhost` is valid and NOT a conflict. Different subdomains are NOT conflicts.
- Export must validate the document and write CRLF hosts text without changing `fileMeta.path`, without creating an automatic backup of the target, and without flushing DNS.
- Manual Backup backs up the active on-disk file via `BackupManager` (retaining `MAX_BACKUPS = 20`) and never clears unsaved editor state.
- Import parses external hosts files while dropping malformed lines (reporting them as skipped warnings) and lets the user choose **Merge (Append)** or **Replace** as an undoable in-memory edit without changing `fileMeta.path` or writing directly to disk.
- Theme preference (`system`, `light`, `dark`) must synchronize `document.documentElement.dataset.theme`, Tailwind's `.dark` class on `document.documentElement`, and CodeMirror's editor theme.

## Review Focus

1. **Equivalent IPv6 notations (`::1` vs `0:0:0:0:0:0:0:1` or `FE80::1` vs `fe80::1`)**: Must canonicalize to the same IPv6 address so identical IPv6 mappings are detected as Duplicates rather than misclassified as Conflicts (pinned in Task 1 & Task 3).
2. **Mixed Duplicate + Conflict on the same hostname (`1.1.1.1 app.local`, `1.1.1.1 app.local`, `2.2.2.2 app.local`)**: Removing Duplicates collapses only the `1.1.1.1` duplicate pair while leaving `2.2.2.2` intact; Resolve Conflicts with `"Skip / Keep all"` leaves all three untouched, while picking `2.2.2.2` removes both `1.1.1.1` entries (pinned in Task 1 & Task 7).
3. **Entry ID collisions when Merging an imported file after prior deletions**: Re-minting imported `HostEntry.id` values must start strictly above the highest existing numeric `entry-N` suffix, not `nodes.length` (pinned in Task 3).
4. **Triggering Export or Import from Text View with unsynced malformed lines**: Must run `syncRawToDocument()` first and block with syntax error feedback instead of exporting stale table state or discarding raw edits (pinned in Task 9).
5. **Manual Backup when source file is missing on disk vs when editor has unsaved changes**: Missing file returns a clear error instead of a false success banner, and backing up an existing file preserves `isDirty` (pinned in Task 2 & Task 9).

---

## Planned File Structure

### Rust Backend (`src-tauri/`)
- Modify `src-tauri/src/hosts.rs` — IP canonicalization & IP family helper; `preview_duplicates`, `preview_conflicts`, `resolve_conflicts`, and `parse_hosts_for_import` (drops malformed lines while recording `RawSyntaxError`s); retain existing `parse_raw_hosts`, `serialize_hosts`, `validate_document`, `upsert_entry`.
- Modify `src-tauri/src/service.rs` — Add `export_hosts`, `create_backup`, `read_hosts_for_import`, `preview_duplicates`, `preview_conflicts`, `resolve_conflicts` methods on `AppService`.
- Modify `src-tauri/src/lib.rs` — Expose new Tauri commands `export_hosts`, `create_backup`, `read_hosts_for_import`, `preview_duplicates`, `preview_conflicts`, `resolve_conflicts` in `generate_handler!`.
- Modify `src-tauri/tests/service_tests.rs` — Integration tests for split duplicate/conflict rules, IPv6 canonicalization, dual-stack non-conflict, selective conflict resolution with skip, export, manual backup, and import parsing.

### Frontend (`src/`)
- Modify `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html` — Tailwind v4 Vite plugin, `@/` path alias, shadcn/ui + Lucide + CodeMirror 6 dependencies.
- Create `components.json`, `src/index.css`, `src/lib/utils.ts` — Tailwind v4 + shadcn/ui CSS theme tokens (`light` & `.dark`) and `cn()` utility.
- Modify `src/test/setup.ts` — Add `jsdom` polyfills (`ResizeObserver`, `scrollIntoView`, pointer capture, `Range.prototype.getClientRects`) required by Radix UI and CodeMirror 6.
- Modify `src/types.ts` — Add `IpFamily`, `DuplicatesPreview`, `DuplicateGroup`, `ConflictsPreview`, `ConflictGroup`, `ConflictOption`, `ConflictResolutionChoice`, `ImportHostsPreview`.
- Modify `src/entryFilters.ts` & Create `src/entryFilters.test.ts` — Canonical IPv4/IPv6 key & family detection, `getEntryIssueFlagsMap`, separated `duplicates` / `conflicts` `QuickFilter` & `FilterCounts`, and `mergeImportedDocument`.
- Create `src/components/ui/*` — shadcn/ui primitives: `button.tsx`, `badge.tsx`, `input.tsx`, `textarea.tsx`, `label.tsx`, `checkbox.tsx`, `select.tsx`, `radio-group.tsx`, `dialog.tsx`, `menubar.tsx`, `table.tsx`, `tabs.tsx`, `pagination.tsx`, `pagination-utils.ts`, `alert.tsx`, `separator.tsx`.
- Create `src/components/HostsCodeEditor.tsx` & `src/components/HostsCodeEditor.test.tsx` — CodeMirror 6 editor with line numbers, hosts syntax highlighting, light/dark theme, and error line markers.
- Create `src/components/AppMenubar.tsx`, `src/components/QuickActionBar.tsx`, & `src/components/AppHeader.test.tsx` — Desktop Menubar (`File`, `Edit`, `Entries`, `DNS`, `View`) + file metadata badges + Quick Action Bar with Lucide icons + view mode toggle.
- Create `src/components/dialogs/RemoveDuplicatesDialog.tsx`, `src/components/dialogs/ResolveConflictsDialog.tsx`, `src/components/dialogs/ImportHostsDialog.tsx`, `src/components/dialogs/RestoreBackupDialog.tsx`, `src/components/dialogs/UnsavedChangesDialog.tsx`, & `src/components/dialogs/CleanupAndFileDialogs.test.tsx`.
- Create `src/components/dialogs/AddEntryDialog.tsx`, `src/components/dialogs/AddFromUrlDialog.tsx`, `src/components/dialogs/IpPickerDialog.tsx`; Modify `src/BulkUrlPanel.tsx` & `src/DnsServersDialog.tsx` to use shadcn/ui primitives.
- Create `src/components/HostsTable.tsx` — Search bar, 5 filter chips (`All`, `Active`, `Disabled`, `Duplicates`, `Conflicts`), bulk selection bar, shadcn `Table` with inline edit and dual badges, and numbered `Pagination`.
- Modify `src/App.tsx`, Delete `src/App.css`, Modify `src/App.test.tsx` — Compose modular components, wire all new commands/shortcuts (`Ctrl+O`), and update/expand full integration test suite.

---

### Task 1: Rust Backend — Separate Duplicate & Conflict Detection and Resolution

**Files:**
- Modify: `src-tauri/src/hosts.rs`
- Modify: `src-tauri/src/service.rs`
- Modify: `src-tauri/src/lib.rs`
- Test: `src-tauri/tests/service_tests.rs`

**Interfaces:**
- Produces in `host_editor_lib::hosts` (all structs derive `Debug, Clone, Serialize, Deserialize, PartialEq, Eq` with `#[serde(rename_all = "camelCase")]`):
  - `pub enum IpFamily { Ipv4, Ipv6, Other }` (`#[serde(rename_all = "lowercase")]`)
  - `pub fn canonicalize_ip(ip: &str) -> (String, IpFamily)` (parses `IpAddr` so `0:0:0:0:0:0:0:1` -> `("::1", IpFamily::Ipv6)`, unparseable -> `(ip.trim().to_ascii_lowercase(), IpFamily::Other)`)
  - `pub enum DuplicateRemovalReason { ExactDuplicate, DisabledShadow }` (`#[serde(rename_all = "snake_case")]`)
  - `pub struct DuplicateRemovedEntry { pub entry: HostEntry, pub reason: DuplicateRemovalReason }`
  - `pub struct DuplicateGroup { pub ip: String, pub hostname: String, pub survivor: HostEntry, pub removed: Vec<DuplicateRemovedEntry> }`
  - `pub struct DuplicatesPreview { pub groups: Vec<DuplicateGroup>, pub total_removed: usize, pub document: HostsDocument }`
  - `pub fn preview_duplicates(document: &HostsDocument) -> DuplicatesPreview`
  - `pub struct ConflictIpOption { pub canonical_ip: String, pub representative: HostEntry, pub entry_ids: Vec<String> }`
  - `pub struct ConflictGroup { pub group_key: String, pub hostname: String, pub ip_family: IpFamily, pub default_canonical_ip: String, pub options: Vec<ConflictIpOption> }`
  - `pub struct ConflictsPreview { pub groups: Vec<ConflictGroup>, pub total_conflicting_entries: usize }`
  - `pub struct ConflictResolutionChoice { pub group_key: String, pub chosen_canonical_ip: Option<String> }` (`None` = Skip / Keep all)
  - `pub struct ResolveConflictsResult { pub document: HostsDocument, pub removed_count: usize }`
  - `pub fn preview_conflicts(document: &HostsDocument) -> ConflictsPreview`
  - `pub fn resolve_conflicts(document: &HostsDocument, choices: &[ConflictResolutionChoice]) -> ResolveConflictsResult`
- Produces Tauri commands in `src-tauri/src/lib.rs`:
  - `preview_duplicates(document: HostsDocument) -> DuplicatesPreview`
  - `preview_conflicts(document: HostsDocument) -> ConflictsPreview`
  - `resolve_conflicts(document: HostsDocument, choices: Vec<ConflictResolutionChoice>) -> ResolveConflictsResult`

- [ ] **Step 1: Write failing Rust integration tests in `src-tauri/tests/service_tests.rs`**

Add tests at the end of `src-tauri/tests/service_tests.rs`:
```rust
#[test]
fn preview_duplicates_groups_only_identical_canonical_ip_and_hostname_pairs() {
    let raw = concat!(
        "# Header\r\n",
        "172.67.147.43 en.example.com # first\r\n",
        "172.67.147.43 EN.EXAMPLE.COM. # exact dup\r\n",
        "172.67.147.43 www.example.com # different subdomain allowed\r\n",
        "104.21.1.1 en.example.com # conflicting IP untouched by dedup\r\n",
        "0:0:0:0:0:0:0:1 ipv6.local\r\n",
        "::1 ipv6.local # canonical IPv6 duplicate\r\n",
    );
    let doc = host_editor_lib::hosts::parse_hosts(raw);
    let preview = host_editor_lib::hosts::preview_duplicates(&doc);

    assert_eq!(preview.total_removed, 2);
    assert_eq!(preview.groups.len(), 2);
    assert_eq!(preview.groups[0].hostname, "en.example.com");
    assert_eq!(preview.groups[0].survivor.comment.as_deref(), Some("exact dup"));
    assert_eq!(preview.groups[1].hostname, "ipv6.local");
    assert_eq!(preview.groups[1].survivor.ip, "::1");
    // Conflicting IP 104.21.1.1 en.example.com and different subdomain www.example.com remain
    let remaining: Vec<_> = preview.document.nodes.iter().filter_map(entry_tuple).collect();
    assert_eq!(remaining.len(), 4);
}

#[test]
fn preview_and_resolve_conflicts_separates_ip_families_and_supports_skip() {
    let raw = concat!(
        "127.0.0.1 localhost\r\n",
        "::1 localhost\r\n", // dual-stack: NOT a conflict
        "1.1.1.1 app.local # old\r\n",
        "1.1.1.1 app.local # old dup\r\n",
        "2.2.2.2 app.local # latest active\r\n",
        "10.0.0.1 api.app.local\r\n",
        "10.0.0.2 api.app.local\r\n",
    );
    let doc = host_editor_lib::hosts::parse_hosts(raw);
    let preview = host_editor_lib::hosts::preview_conflicts(&doc);

    // localhost is excluded; app.local and api.app.local are conflicts
    assert_eq!(preview.groups.len(), 2);
    assert_eq!(preview.groups[0].hostname, "app.local");
    assert_eq!(preview.groups[0].default_canonical_ip, "2.2.2.2");
    assert_eq!(preview.groups[0].options.len(), 2);

    // Pick 1.1.1.1 for app.local (collapses to 1 survivor) and Skip api.app.local (None)
    let result = host_editor_lib::hosts::resolve_conflicts(
        &doc,
        &[
            host_editor_lib::hosts::ConflictResolutionChoice {
                group_key: preview.groups[0].group_key.clone(),
                chosen_canonical_ip: Some("1.1.1.1".to_string()),
            },
            host_editor_lib::hosts::ConflictResolutionChoice {
                group_key: preview.groups[1].group_key.clone(),
                chosen_canonical_ip: None,
            },
        ],
    );
    assert_eq!(result.removed_count, 2); // 1 duplicate 1.1.1.1 + 1 competing 2.2.2.2 removed
    let remaining: Vec<_> = result.document.nodes.iter().filter_map(entry_tuple).collect();
    assert_eq!(remaining.len(), 5); // 2 localhost + 1 app.local (1.1.1.1 # old dup) + 2 api.app.local
}
```

- [ ] **Step 2: Run `cargo test` to verify compilation fails**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: FAIL with missing `preview_duplicates`, `preview_conflicts`, `resolve_conflicts`.

- [ ] **Step 3: Implement duplicate & conflict functions in `src-tauri/src/hosts.rs`, `service.rs`, and `lib.rs`**

In `src-tauri/src/hosts.rs`:
- Implement `canonicalize_ip(ip: &str) -> (String, IpFamily)` using `ip.trim().parse::<IpAddr>()` (`IpAddr::V4(v4) => (v4.to_string(), IpFamily::Ipv4)`, `IpAddr::V6(v6) => (v6.to_string(), IpFamily::Ipv6)`, `Err(_) => (ip.trim().to_ascii_lowercase(), IpFamily::Other)`).
- Implement `preview_duplicates`: group entry node indices by `(canonical_ip, normalize_hostname(&entry.hostname))`, keep last `enabled` entry (or last entry if all disabled) as `survivor`, mark others removed with `DisabledShadow` (if `survivor.enabled && !entry.enabled`) or `ExactDuplicate`.
- Implement `preview_conflicts`: group entry node indices by `group_key = format!("{}:{:?}", norm_host, ip_family).to_ascii_lowercase()`. Keep only groups with `>= 2` distinct `canonical_ip`s. For each distinct `canonical_ip` in insertion order, build `ConflictIpOption` whose `representative` is the last enabled entry for that IP (or last entry if all disabled). Set `default_canonical_ip` to the `canonical_ip` of the last enabled entry across the whole group (or last entry if all disabled).
- Implement `resolve_conflicts`: build a lookup from `group_key -> Option<String>`. For each group where `chosen_canonical_ip` is `Some(chosen_ip)` (canonicalized), find the `ConflictIpOption` matching `chosen_ip`, keep its `representative.id`, and drop all other entries belonging to that `(norm_host, ip_family)` group. Leave groups with `None` (or omitted from `choices`) untouched.
- Expose forwarding methods on `AppService` in `src-tauri/src/service.rs` and `#[tauri::command]` handlers in `src-tauri/src/lib.rs` (keep `preview_deduplication` temporarily until `App.tsx` switches in Task 9 so existing code continues compiling, then remove if unused, or keep backward-compatible).

- [ ] **Step 4: Run `cargo test` to verify all Rust tests pass**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS (all existing + 2 new tests pass).

- [ ] **Step 5: Commit**

Run: `git add src-tauri/src/hosts.rs src-tauri/src/service.rs src-tauri/src/lib.rs src-tauri/tests/service_tests.rs; if ($LASTEXITCODE -eq 0) { git commit -m "feat(rust): separate duplicate and conflict detection and resolution" }`

---

### Task 2: Rust Backend — Export, Manual Backup, and Safe Import Parsing

**Files:**
- Modify: `src-tauri/src/hosts.rs`
- Modify: `src-tauri/src/service.rs`
- Modify: `src-tauri/src/lib.rs`
- Test: `src-tauri/tests/service_tests.rs`

**Interfaces:**
- Produces in `host_editor_lib::hosts`:
  - `pub fn parse_hosts_for_import(raw_text: &str) -> ParseRawResult` (identical to `parse_raw_hosts` except malformed active lines push a `RawSyntaxError` and are **omitted** from `nodes` instead of being inserted as unprefixed `HostsNode::Comment`)
- Produces in `host_editor_lib::service`:
  - `pub struct ImportHostsPreview { pub path: String, pub document: HostsDocument, pub entry_count: usize, pub errors: Vec<RawSyntaxError> }` (`#[serde(rename_all = "camelCase")]`)
  - `AppService::export_hosts(&self, path: PathBuf, document: &HostsDocument) -> Result<String, SaveError>`
  - `AppService::create_manual_backup(&self, path: PathBuf) -> Result<BackupEntry, String>`
  - `AppService::read_hosts_for_import(&self, path: PathBuf) -> Result<ImportHostsPreview, String>`
- Produces Tauri commands in `src-tauri/src/lib.rs`:
  - `export_hosts(path: String, document: HostsDocument) -> Result<String, SaveError>`
  - `create_backup(path: String) -> Result<BackupEntry, String>`
  - `read_hosts_for_import(path: String) -> Result<ImportHostsPreview, String>`

- [ ] **Step 1: Write failing Rust integration tests in `src-tauri/tests/service_tests.rs`**

Add tests for:
1. `export_hosts_writes_validated_copy_without_backup_or_dns_flush`: verifies `export_hosts` writes CRLF serialized content to target path, leaves `flusher.call_count() == 0`, creates `0` backups in `list_backups()`, and returns `Err(SaveError::Validation { .. })` when an entry has an invalid IP.
2. `create_manual_backup_snapshots_existing_file_and_errors_when_missing`: verifies `create_manual_backup` returns a `BackupEntry` present in `list_backups()`, and returns `Err` when the target path does not exist on disk.
3. `read_hosts_for_import_counts_entries_and_drops_malformed_lines_with_warnings`: writes a file containing 2 valid entries, 1 comment, and 1 malformed line (`not-an-ip bad line`), calls `read_hosts_for_import`, asserts `entry_count == 2`, `errors.len() == 1`, and `serialize_hosts(&preview.document)` does **not** contain `not-an-ip`.

- [ ] **Step 2: Run `cargo test` to verify compilation fails**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: FAIL with missing `export_hosts`, `create_manual_backup`, `read_hosts_for_import`.

- [ ] **Step 3: Implement `parse_hosts_for_import`, `export_hosts`, `create_manual_backup`, and `read_hosts_for_import`**

- In `src-tauri/src/hosts.rs`: extract shared helper `parse_raw_hosts_inner(raw_text: &str, keep_malformed_as_raw_comment: bool) -> ParseRawResult`; `parse_raw_hosts` passes `true`, `parse_hosts_for_import` passes `false`.
- In `src-tauri/src/service.rs`:
  - `export_hosts`: run `validate_document(document)` -> if non-empty return `Err(SaveError::Validation { errors })`; serialize via `serialize_hosts(document)`, write via `write_file_safely(&path, raw_text.as_bytes())`, return `Ok(path.to_string_lossy().into_owned())`.
  - `create_manual_backup`: call `self.backup_manager().create_backup(&path)?` and map `None` to `Err(format!("Cannot back up '{}': file does not exist.", path.display()))`.
  - `read_hosts_for_import`: read file to string, run `parse_hosts_for_import(&raw)`, count `HostsNode::Entry` nodes as `entry_count`, return `ImportHostsPreview`.
- Register `export_hosts`, `create_backup` (delegating to `state.create_manual_backup(PathBuf::from(path))`), and `read_hosts_for_import` in `src-tauri/src/lib.rs`.

- [ ] **Step 4: Run `cargo test` to verify all Rust tests pass**

Run: `cargo test --manifest-path src-tauri/Cargo.toml`
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add src-tauri/src/hosts.rs src-tauri/src/service.rs src-tauri/src/lib.rs src-tauri/tests/service_tests.rs; if ($LASTEXITCODE -eq 0) { git commit -m "feat(rust): add export, manual backup, and safe import commands" }`

---

### Task 3: Frontend Types, Canonical IP/Family Filter Logic & Import Merge Utility

**Files:**
- Modify: `src/types.ts`
- Modify: `src/entryFilters.ts`
- Create: `src/entryFilters.test.ts`

**Interfaces:**
- Produces in `src/types.ts`:
  - `export type IpFamily = "ipv4" | "ipv6" | "other";`
  - `export type DuplicateRemovalReason = "exact_duplicate" | "disabled_shadow";`
  - `export interface DuplicateRemovedEntry { entry: HostEntry; reason: DuplicateRemovalReason }`
  - `export interface DuplicateGroup { ip: string; hostname: string; survivor: HostEntry; removed: DuplicateRemovedEntry[] }`
  - `export interface DuplicatesPreview { groups: DuplicateGroup[]; totalRemoved: number; document: HostsDocument }`
  - `export interface ConflictIpOption { canonicalIp: string; representative: HostEntry; entryIds: string[] }`
  - `export interface ConflictGroup { groupKey: string; hostname: string; ipFamily: IpFamily; defaultCanonicalIp: string; options: ConflictIpOption[] }`
  - `export interface ConflictsPreview { groups: ConflictGroup[]; totalConflictingEntries: number }`
  - `export interface ConflictResolutionChoice { groupKey: string; chosenCanonicalIp: string | null }`
  - `export interface ResolveConflictsResult { document: HostsDocument; removedCount: number }`
  - `export interface ImportHostsPreview { path: string; document: HostsDocument; entryCount: number; errors: RawSyntaxError[] }`
- Produces in `src/entryFilters.ts`:
  - `export type QuickFilter = "all" | "active" | "disabled" | "duplicates" | "conflicts";`
  - `export interface EntryIssueFlags { duplicate: boolean; conflict: boolean }`
  - `export interface FilterCounts { all: number; active: number; disabled: number; duplicates: number; conflicts: number }`
  - `export function canonicalizeIp(ip: string): { canonicalIp: string; family: IpFamily }`
  - `export function getEntryIssueFlagsMap(entries: HostEntry[]): Map<string, EntryIssueFlags>` (keyed by `entry.id`)
  - `export function computeFilterCounts(entries: HostEntry[], flagsByEntryId: Map<string, EntryIssueFlags>): FilterCounts`
  - `export function filterEntries(entries: HostEntry[], activeFilter: QuickFilter, searchQuery: string, flagsByEntryId: Map<string, EntryIssueFlags>): HostEntry[]`
  - `export function mergeImportedDocument(current: HostsDocument, imported: HostsDocument): HostsDocument`

- [ ] **Step 1: Write failing unit tests in `src/entryFilters.test.ts`**

Create `src/entryFilters.test.ts` testing:
1. Same IP + same hostname = `duplicate: true, conflict: false`; same IP + different subdomain (`en.pornhub.com` vs `www.pornhub.com`) = `duplicate: false, conflict: false`.
2. Equivalent IPv6 notations (`0:0:0:0:0:0:0:1` and `::1` for `ipv6.local`) canonicalize to `::1` (`ipv6`) and flag `duplicate: true, conflict: false`.
3. Dual-stack `127.0.0.1 localhost` + `::1 localhost` flags `duplicate: false, conflict: false`.
4. Mixed group (`1.1.1.1 app.local`, `1.1.1.1 app.local`, `2.2.2.2 app.local`): first two have `{ duplicate: true, conflict: true }`, third has `{ duplicate: false, conflict: true }`; `computeFilterCounts` reports `duplicates: 2, conflicts: 3`; `filterEntries(..., "duplicates", ...)` returns 2 entries and `"conflicts"` returns 3 entries.
5. `mergeImportedDocument`: when `current` has entries `entry-1` and `entry-10` (after deletions) and `imported` has `entry-1` and `entry-2`, merged document preserves `current.nodes` followed by imported nodes with entry IDs `entry-11` and `entry-12` (zero duplicate IDs).

- [ ] **Step 2: Run Vitest on `src/entryFilters.test.ts` to verify it fails**

Run: `pnpm vitest run src/entryFilters.test.ts`
Expected: FAIL.

- [ ] **Step 3: Update `src/types.ts` and implement `src/entryFilters.ts`**

- Implement RFC-5952 IPv4/IPv6 canonicalizer in `canonicalizeIp(ip: string)`:
  - Valid IPv4 (`a.b.c.d` with octets `0..255`) -> normalized decimal octets, `family: "ipv4"`.
  - Valid IPv6 (8 16-bit hex groups with `::` expansion) -> expand to 8 `u16` groups, compress longest run of `>= 2` zero groups to `::`, lowercase hex, `family: "ipv6"`.
  - Otherwise -> `{ canonicalIp: ip.trim().toLowerCase(), family: "other" }`.
- Implement `getEntryIssueFlagsMap`, `computeFilterCounts`, `filterEntries`, and `mergeImportedDocument` (computing `maxId` across `current.nodes` from `entry-(\d+)` regex, then assigning `entry-${++maxId}` to each imported `HostEntry`).

- [ ] **Step 4: Run `src/entryFilters.test.ts` to verify it passes**

Run: `pnpm vitest run src/entryFilters.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add src/types.ts src/entryFilters.ts src/entryFilters.test.ts; if ($LASTEXITCODE -eq 0) { git commit -m "feat(filters): split duplicate and conflict flags with IPv6 canonicalization and import merge" }`

---

### Task 4: Tailwind CSS v4, shadcn/ui Primitives, Lucide Icons & jsdom Polyfills

**Files:**
- Modify: `package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `src/main.tsx`, `src/test/setup.ts`
- Create: `components.json`, `src/index.css`, `src/lib/utils.ts`
- Create: `src/components/ui/button.tsx`, `badge.tsx`, `input.tsx`, `textarea.tsx`, `label.tsx`, `checkbox.tsx`, `select.tsx`, `radio-group.tsx`, `dialog.tsx`, `menubar.tsx`, `table.tsx`, `tabs.tsx`, `pagination.tsx`, `pagination-utils.ts`, `alert.tsx`, `separator.tsx`
- Test: `src/components/ui/pagination-utils.test.ts`

**Interfaces:**
- Produces `@/` alias mapped to `./src/*` across TypeScript, Vite, and Vitest.
- Produces standard shadcn/ui exports under `@/components/ui/*` plus `getPaginationItems(currentPage: number, totalPages: number): Array<number | "ellipsis">` (`currentPage` is 0-indexed, returned page numbers are 0-indexed).

- [ ] **Step 1: Install Tailwind v4, Radix/shadcn dependencies, Lucide, and `@types/node`**

Run (outside sandbox per pnpm package-install rule):
`pnpm add lucide-react class-variance-authority clsx tailwind-merge @radix-ui/react-slot @radix-ui/react-label @radix-ui/react-separator @radix-ui/react-checkbox @radix-ui/react-dialog @radix-ui/react-menubar @radix-ui/react-radio-group @radix-ui/react-select @radix-ui/react-tabs`
and devDependencies:
`pnpm add -D tailwindcss @tailwindcss/vite @types/node`

- [ ] **Step 2: Write failing test for numbered pagination windowing in `src/components/ui/pagination-utils.test.ts`**

Create `src/components/ui/pagination-utils.test.ts` asserting:
- `getPaginationItems(0, 1)` -> `[0]`
- `getPaginationItems(2, 5)` -> `[0, 1, 2, 3, 4]`
- `getPaginationItems(0, 12)` -> `[0, 1, 2, "ellipsis", 11]`
- `getPaginationItems(5, 12)` -> `[0, "ellipsis", 4, 5, 6, "ellipsis", 11]`
- `getPaginationItems(11, 12)` -> `[0, "ellipsis", 9, 10, 11]`

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm vitest run src/components/ui/pagination-utils.test.ts`
Expected: FAIL.

- [ ] **Step 4: Configure `@/` aliases, Tailwind v4 `src/index.css`, `src/test/setup.ts` polyfills, and `src/components/ui/*` primitives**

- Add `"baseUrl": "."` and `"paths": { "@/*": ["./src/*"] }` to `tsconfig.json`.
- Add `@tailwindcss/vite` plugin and `resolve: { alias: { "@": path.resolve(__dirname, "./src") } }` to `vite.config.ts` and `resolve.alias` to `vitest.config.ts`.
- Create `src/index.css` with `@import "tailwindcss";`, `@custom-variant dark (&:where(.dark, .dark *));`, and clean slate/neutral CSS variables (`--background`, `--foreground`, `--card`, `--primary`, `--secondary`, `--muted`, `--accent`, `--destructive`, `--border`, `--input`, `--ring`) for `:root` and `.dark`. Import `./index.css` in `src/main.tsx`.
- Update `src/test/setup.ts` to polyfill `globalThis.ResizeObserver`, `Element.prototype.scrollIntoView`, `Element.prototype.hasPointerCapture`, `Element.prototype.setPointerCapture`, `Element.prototype.releasePointerCapture`, and `Range.prototype.getClientRects` / `getBoundingClientRect` if missing in `jsdom`.
- Create `src/lib/utils.ts` (`cn`), `components.json`, `src/components/ui/pagination-utils.ts`, and all listed shadcn/ui primitive components in `src/components/ui/`.

- [ ] **Step 5: Run Vitest and production build check**

Run: `pnpm vitest run src/components/ui/pagination-utils.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

Run: `git add package.json pnpm-lock.yaml tsconfig.json vite.config.ts vitest.config.ts components.json src/main.tsx src/index.css src/lib/utils.ts src/test/setup.ts src/components/ui; if ($LASTEXITCODE -eq 0) { git commit -m "feat(ui): set up Tailwind v4, shadcn/ui primitives, and numbered pagination helper" }`

---

### Task 5: CodeMirror 6 Hosts Text Editor (`HostsCodeEditor`)

**Files:**
- Modify: `package.json`
- Create: `src/components/HostsCodeEditor.tsx`
- Test: `src/components/HostsCodeEditor.test.tsx`

**Interfaces:**
- Consumes: `RawSyntaxError` from `@/types`
- Produces:
  ```tsx
  export interface HostsCodeEditorProps {
    value: string;
    onChange: (nextValue: string) => void;
    resolvedTheme: "light" | "dark";
    syntaxErrors: RawSyntaxError[];
    readOnly?: boolean;
  }
  export function HostsCodeEditor(props: HostsCodeEditorProps): JSX.Element;
  ```

- [ ] **Step 1: Install CodeMirror 6 packages**

Run (outside sandbox per pnpm rule):
`pnpm add @codemirror/state @codemirror/view @codemirror/language @codemirror/commands @codemirror/search @lezer/highlight`

- [ ] **Step 2: Write failing tests in `src/components/HostsCodeEditor.test.tsx`**

Test cases:
1. Renders initial `value` inside an accessible editor (`screen.getByRole("textbox", { name: /raw hosts file content/i })`) with line numbers gutter.
2. Propagates edits via `onChange` when text is changed/dispatched.
3. Highlights lines listed in `syntaxErrors` with `.cm-hosts-error-line` decoration and renders an accessible error line summary/attribute (`data-error-lines="2"`).

- [ ] **Step 3: Run test to verify it fails**

Run: `pnpm vitest run src/components/HostsCodeEditor.test.tsx`
Expected: FAIL.

- [ ] **Step 4: Implement `src/components/HostsCodeEditor.tsx`**

- Use `EditorView` + `EditorState` with compartments (`themeCompartment`, `errorCompartment`, `readOnlyCompartment`) so `resolvedTheme` and `syntaxErrors` reconfigure smoothly without recreating the editor or losing cursor position.
- Add `lineNumbers()`, `highlightActiveLine()`, `history()`, `keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap])`, and `StreamLanguage.define(...)` highlighting comments (`# ...`), IP tokens at start of line, hostnames, and trailing `# comments`.
- Add `EditorView.contentAttributes.of({ "aria-label": "Raw hosts file content", role: "textbox", "aria-multiline": "true" })` plus a `StateField` / `ViewPlugin` applying `Decoration.line({ class: "cm-hosts-error-line" })` for each `err.line` (`1..doc.lines`), and expose `data-error-lines` on the wrapper container.

- [ ] **Step 5: Run test to verify it passes**

Run: `pnpm vitest run src/components/HostsCodeEditor.test.tsx`
Expected: PASS.

- [ ] **Step 6: Commit**

Run: `git add package.json pnpm-lock.yaml src/components/HostsCodeEditor.tsx src/components/HostsCodeEditor.test.tsx; if ($LASTEXITCODE -eq 0) { git commit -m "feat(editor): add CodeMirror 6 hosts text editor with syntax and error highlighting" }`

---

### Task 6: Header Navigation — `AppMenubar` & `QuickActionBar`

**Files:**
- Create: `src/components/AppMenubar.tsx`
- Create: `src/components/QuickActionBar.tsx`
- Test: `src/components/AppHeader.test.tsx`

**Interfaces:**
- Produces `AppMenubar` with menus:
  - **File**: `Open...` (`Ctrl+O`), `Save` (`Ctrl+S`), `Save As...`, `Import...`, `Export...`, `Backup Now`, `Restore Backup...`
  - **Edit**: `Undo` (`Ctrl+Z`), `Redo` (`Ctrl+Y`)
  - **Entries**: `Add Entry...`, `Add from URL...`, `Remove Duplicates...`, `Resolve Conflicts...` (disabled when `viewMode === "raw"`)
  - **DNS**: `Flush DNS`, `Auto-flush DNS on Save` (`MenubarCheckboxItem`), `DNS Servers...`
  - **View**: `Table View` / `Text View` (`MenubarRadioGroup`), `Theme` submenu (`System`, `Light`, `Dark` `MenubarRadioGroup`)
  - Right status strip: file path, `System` badge, `Unsaved changes` badge (`role="status"`), entry count badge.
- Produces `QuickActionBar` with Lucide icon buttons:
  - `Save`, `Backup`, `Import`, `Export` | `Add Entry`, `Add from URL`, `Flush DNS` | `Undo`, `Redo`
  - Right side: `Tabs` segmented switch (`Table View` / `Text View`).

- [ ] **Step 1: Write failing tests in `src/components/AppHeader.test.tsx`**

Verify:
1. All 5 Menubar triggers (`File`, `Edit`, `Entries`, `DNS`, `View`) open and invoke their respective callbacks (`onOpen`, `onSave`, `onSaveAs`, `onImport`, `onExport`, `onBackupNow`, `onOpenRestore`, `onRemoveDuplicates`, `onResolveConflicts`, `onAutoFlushChange`, `onThemeChange`, `onOpenDnsManager`).
2. `QuickActionBar` renders quick buttons with icons (`Save`, `Backup`, `Import`, `Export`, `Add Entry`, `Add from URL`, `Flush DNS`, `Undo`, `Redo`), disables `Add Entry` / `Add from URL` when `viewMode === "raw"`, and switches views via `Table View` / `Text View` tabs.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/components/AppHeader.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `src/components/AppMenubar.tsx` and `src/components/QuickActionBar.tsx`**

Use `@/components/ui/menubar`, `@/components/ui/button`, `@/components/ui/badge`, `@/components/ui/separator`, `@/components/ui/tabs`, and `lucide-react` icons (`FolderOpen`, `Save`, `FileDown`, `FileUp`, `Archive`, `History`, `Undo2`, `Redo2`, `Plus`, `Globe`, `CopyMinus`, `GitCompareArrows`, `RefreshCw`, `Server`, `Table2`, `FileCode2`, `SunMoon`).

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run src/components/AppHeader.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add src/components/AppMenubar.tsx src/components/QuickActionBar.tsx src/components/AppHeader.test.tsx; if ($LASTEXITCODE -eq 0) { git commit -m "feat(ui): add shadcn AppMenubar and QuickActionBar with Lucide icons" }`

---

### Task 7: Cleanup & File Operation Dialogs (`RemoveDuplicates`, `ResolveConflicts`, `Import`, `RestoreBackup`, `UnsavedChanges`)

**Files:**
- Create: `src/components/dialogs/RemoveDuplicatesDialog.tsx`
- Create: `src/components/dialogs/ResolveConflictsDialog.tsx`
- Create: `src/components/dialogs/ImportHostsDialog.tsx`
- Create: `src/components/dialogs/RestoreBackupDialog.tsx`
- Create: `src/components/dialogs/UnsavedChangesDialog.tsx`
- Test: `src/components/dialogs/CleanupAndFileDialogs.test.tsx`

**Interfaces:**
- Consumes: `DuplicatesPreview`, `ConflictsPreview`, `ConflictResolutionChoice`, `ImportHostsPreview`, `BackupEntry`, `BackupContent` from `@/types` and `Pagination` + `getPaginationItems` from `@/components/ui/*`.
- Produces:
  - `RemoveDuplicatesDialog({ preview, onConfirm, onClose })` (paginated at 50 groups/page with numbered `Pagination`)
  - `ResolveConflictsDialog({ preview, onResolve: (choices: ConflictResolutionChoice[]) => void, onClose })` (radio group per `ConflictGroup` pre-selected to `defaultCanonicalIp` + `"__skip__"` option labeled `"Skip / Keep all"`, live removal count in confirm button, disabled confirm button when live removal count is `0`, paginated at 50 groups/page)
  - `ImportHostsDialog({ preview, onMerge, onReplace, onClose })` (displays source path, `entryCount`, skipped malformed line warnings if `preview.errors.length > 0`, and **Merge (Append)** vs **Replace** actions)
  - `RestoreBackupDialog(...)` and `UnsavedChangesDialog(...)` (supports `"open" | "close" | "restore"` actions).

- [ ] **Step 1: Write failing tests in `src/components/dialogs/CleanupAndFileDialogs.test.tsx`**

Test cases:
1. `RemoveDuplicatesDialog` displays exact duplicate groups, `Keep` survivor badge, `Exact duplicate` / `Disabled shadow` badges, and calls `onConfirm`.
2. `ResolveConflictsDialog` pre-selects `defaultCanonicalIp`, updates the live removal count when switching an IP or selecting `"Skip / Keep all"`, disables apply if all groups are skipped, and passes exact `ConflictResolutionChoice[]` (`chosenCanonicalIp: null` for skipped groups) to `onResolve`.
3. `ImportHostsDialog` shows parsed entry count, renders malformed-line warnings when `errors` is non-empty, and triggers `onMerge` or `onReplace`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/components/dialogs/CleanupAndFileDialogs.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement the 5 dialog components under `src/components/dialogs/`**

Build all 5 dialogs with `@/components/ui/dialog`, `@/components/ui/radio-group`, `@/components/ui/button`, `@/components/ui/badge`, `@/components/ui/alert`, and `@/components/ui/pagination`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run src/components/dialogs/CleanupAndFileDialogs.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add src/components/dialogs; if ($LASTEXITCODE -eq 0) { git commit -m "feat(dialogs): add duplicate, interactive conflict, import, restore, and unsaved dialogs" }`

---

### Task 8: Entry & DNS Dialogs Migrated to shadcn/ui

**Files:**
- Create: `src/components/dialogs/AddEntryDialog.tsx`
- Create: `src/components/dialogs/AddFromUrlDialog.tsx`
- Create: `src/components/dialogs/IpPickerDialog.tsx`
- Modify: `src/BulkUrlPanel.tsx`
- Modify: `src/DnsServersDialog.tsx`
- Test: `src/components/dialogs/EntryAndDnsDialogs.test.tsx`

**Interfaces:**
- Produces `AddEntryDialog`, `AddFromUrlDialog` (using shadcn `Tabs` for `Single` / `Bulk` and embedding migrated `BulkUrlPanel`), `IpPickerDialog`, and shadcn-migrated `DnsServersDialog` (preserving `export function validateCustomDnsServerInput(...)`).

- [ ] **Step 1: Write failing tests in `src/components/dialogs/EntryAndDnsDialogs.test.tsx`**

Verify:
1. `AddEntryDialog` validates required IP & hostname and submits trimmed payload.
2. `AddFromUrlDialog` switches between `Single` and `Bulk` tabs, performs single lookup, and renders `BulkUrlPanel`.
3. `DnsServersDialog` adds, edits, selects, and deletes custom DNS servers inside a shadcn `Dialog` while preserving `validateCustomDnsServerInput`.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm vitest run src/components/dialogs/EntryAndDnsDialogs.test.tsx`
Expected: FAIL.

- [ ] **Step 3: Implement `AddEntryDialog`, `AddFromUrlDialog`, `IpPickerDialog` and migrate `BulkUrlPanel.tsx` & `DnsServersDialog.tsx` to shadcn/ui**

Use shadcn `Dialog`, `Tabs`, `Input`, `Textarea`, `Label`, `Button`, `Badge`, `Alert`, and native/shadcn `Select` controls (keeping accessible labels identical to existing tests so keyboard and screen-reader behavior stays rock-solid).

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm vitest run src/components/dialogs/EntryAndDnsDialogs.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add src/components/dialogs/AddEntryDialog.tsx src/components/dialogs/AddFromUrlDialog.tsx src/components/dialogs/IpPickerDialog.tsx src/BulkUrlPanel.tsx src/DnsServersDialog.tsx src/components/dialogs/EntryAndDnsDialogs.test.tsx; if ($LASTEXITCODE -eq 0) { git commit -m "feat(dialogs): migrate entry, URL lookup, IP picker, and DNS server dialogs to shadcn/ui" }`

---

### Task 9: `HostsTable` with Numbered Pagination & Full `App.tsx` Assembly

**Files:**
- Create: `src/components/HostsTable.tsx`
- Modify: `src/App.tsx`
- Delete: `src/App.css`
- Modify: `src/App.test.tsx`

**Interfaces:**
- Consumes all modules produced in Tasks 1–8.
- Produces `src/components/HostsTable.tsx` (search input, 5 quick filter chips `All` / `Active` / `Disabled` / `Duplicates` / `Conflicts`, bulk selection bar, shadcn `Table` with independent `Duplicate` and `Conflict` badges per row, inline row editing, Lucide row actions `Re-lookup` / `Edit` / `Delete`, and bottom numbered `Pagination` with `Showing X–Y of Z`, `Previous`, page numbers + ellipsis, `Next`) and the refactored `src/App.tsx`.

- [ ] **Step 1: Update & expand integration tests in `src/App.test.tsx`**

Update existing tests in `src/App.test.tsx` for the new UI surfaces and add dedicated integration tests covering:
1. **Separate Duplicate vs Conflict filters & badges**:
   - Chips render `All (N)`, `Active (N)`, `Disabled (N)`, `Duplicates (N)`, `Conflicts (N)`.
   - `172.67.147.43 en.pornhub.com` x2 shows `Duplicate` badge; `172.67.147.43 www.pornhub.com` shows no badge; `127.0.0.1 localhost` + `::1 localhost` shows no `Conflict` badge; `1.1.1.1 api.local` + `2.2.2.2 api.local` shows `Conflict` badge.
2. **Separate Remove Duplicates vs Resolve Conflicts flows**:
   - `Entries -> Remove Duplicates...` invokes `preview_duplicates` and leaves conflicts untouched.
   - `Entries -> Resolve Conflicts...` invokes `preview_conflicts`, lets the user pick a specific IP or `"Skip / Keep all"`, invokes `resolve_conflicts`, and commits as a single Undo/Redo step.
3. **Export, Manual Backup, and Import (Merge & Replace)**:
   - `Export` button / `File -> Export...` syncs raw text first (blocking if Text View has malformed lines!), opens `save()` dialog, invokes `export_hosts`, and keeps `fileMeta.path` on `C:\Windows\System32\drivers\etc\hosts`.
   - `Backup` button / `File -> Backup Now` invokes `create_backup`, shows confirmation notice (or error alert if disk file is missing), and preserves `Unsaved changes` badge when dirty.
   - `Import` button / `File -> Import...` syncs raw text first (blocking if malformed), opens `open()` dialog, invokes `read_hosts_for_import`, lets user choose **Merge (Append)** (re-ID-ing entries without collisions) or **Replace**, marks document dirty without changing `fileMeta.path`, and supports `Ctrl+Z` Undo.
4. **Menubar, Theme `.dark` sync, `Ctrl+O`, Numbered Pagination, and CodeMirror Text View**:
   - Theme change via `View -> Theme` updates both `document.documentElement.dataset.theme` and `document.documentElement.classList.contains("dark")`.
   - Large table (>200 entries, e.g. 650 entries = 4 pages) renders numbered page links (`1`, `2`, `3`, `4`) and jumps directly to page `3` when clicking `3`.
   - Switching to `Text View` renders `HostsCodeEditor`, syncs edits back to `Table View`, and highlights syntax error lines when malformed.

- [ ] **Step 2: Run Vitest to confirm new/updated tests fail before wiring `HostsTable` and `App.tsx`**

Run: `pnpm test`
Expected: FAIL.

- [ ] **Step 3: Implement `src/components/HostsTable.tsx`, refactor `src/App.tsx`, and remove `src/App.css`**

- Build `src/components/HostsTable.tsx` using shadcn `Table`, `Checkbox`, `Input`, `Button`, `Badge`, and numbered `Pagination` (`getPaginationItems`).
- Refactor `src/App.tsx`:
  - Sync theme to both `document.documentElement.dataset.theme = resolved` and `document.documentElement.classList.toggle("dark", resolved === "dark")`.
  - Wire `Ctrl+O` (respecting unsaved-changes guard) alongside `Ctrl+S`, `Ctrl+Z`, `Ctrl+Y`.
  - Wire `handleExportClick`, `handleManualBackupClick`, `handleImportClick` (`handleConfirmImportMerge` using `mergeImportedDocument` and `handleConfirmImportReplace`), `handleRemoveDuplicatesClick` (`preview_duplicates`), and `handleResolveConflictsClick` (`preview_conflicts` -> `resolve_conflicts`).
  - Ensure `handleExportClick` and `handleImportClick` call `syncRawToDocument()` first when in `viewMode === "raw"`, aborting if it returns `null` (malformed lines).
  - Replace all banners with shadcn `Alert`, render `AppMenubar` + `QuickActionBar`, `HostsTable` / `HostsCodeEditor`, and all dialog components.
  - Delete `src/App.css` (and remove unused `preview_deduplication` command in Rust if no longer referenced, verifying `cargo test` still passes).

- [ ] **Step 4: Run full frontend test suite, Rust test suite, and production build**

Run:
1. `pnpm test`
2. `pnpm build`
3. `cargo test --manifest-path src-tauri/Cargo.toml`

Expected: All Vitest suites PASS, TypeScript + Vite production build PASSES with 0 errors, and all Cargo unit/integration tests PASS.

- [ ] **Step 5: Commit**

Run: `git add -A; if ($LASTEXITCODE -eq 0) { git commit -m "feat: complete shadcn/ui redesign, menubar, numbered pagination, CodeMirror text view, and file/cleanup workflows" }`

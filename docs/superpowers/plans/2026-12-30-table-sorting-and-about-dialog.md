# Table Sorting & About Dialog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add view-only 3-state column sorting (`Status`, `IP Address`, `Hostname`, `Comment`) to `HostsTable` and add an `About` menu item + `AboutDialog` with SolidStack Host Editor branding.

**Architecture:** Add pure, unit-tested sorting utilities (`SortColumn`, `SortDirection`, `SortState`, `cycleSortState`, `sortEntries`) to `src/entryFilters.ts`, wire clickable sortable `<TableHead>` buttons with `aria-sort` in `src/components/HostsTable.tsx`, add an `About` button next to `View` in `src/components/AppMenubar.tsx`, and create `src/components/dialogs/AboutDialog.tsx` reading `version` from `package.json` and opening the GitHub URL via `@tauri-apps/plugin-opener`.

**Tech Stack:** React 19, TypeScript 6, Tailwind CSS v4, shadcn/ui (`Dialog`, `Button`, `Badge`, `Menubar`), `lucide-react`, `@tauri-apps/plugin-opener`, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-30-table-sorting-and-about-dialog-design.md`

## Global Constraints

- Zero new npm or Cargo dependencies.
- Sorting is strictly view-only: never mutate `history.present.nodes` and never mark `isDirty`.
- Empty comments sort to the bottom in both ascending and descending directions.
- `AboutDialog` displays: `SolidStack Host Editor`, dynamic `package.json` version, developer `Faisal Indrawan`, GitHub `https://github.com/isalindrawan`, license `Open Source (MIT)`.

## Review Focus

1. **Numeric IPv4 sorting (`10.0.0.2` vs `10.0.0.10` vs `192.168.1.1`)**: Must compare by 32-bit unsigned IPv4 value, not lexicographical string order (pinned in Task 1).
2. **Empty comments in both `asc` and `desc`**: Entries with `comment === null` or whitespace-only comment must stay at the bottom regardless of sort direction (pinned in Task 1).
3. **Pagination reset & clean dirty state on sort**: Sorting on page 2 must reset to page 1 and must NOT show `Unsaved changes` (pinned in Task 2).
4. **Opening GitHub URL outside Tauri / in tests**: Calling `openUrl` from `@tauri-apps/plugin-opener` must gracefully fall back or not crash when Tauri opener IPC is mocked/unavailable (pinned in Task 2).
5. **Switching to a different column while sorted `desc`**: Clicking a new column must start at `asc` rather than continuing `desc` or clearing to `none` (pinned in Task 1).

---

### Task 1: Pure Column Sorting Utility (`src/entryFilters.ts`)

**Files:**
- Modify: `src/entryFilters.ts`
- Modify: `src/entryFilters.test.ts`

**Interfaces:**
- Produces in `src/entryFilters.ts`:
  - `export type SortColumn = "status" | "ip" | "hostname" | "comment";`
  - `export type SortDirection = "asc" | "desc";`
  - `export type SortState = { column: SortColumn; direction: SortDirection } | null;`
  - `export function cycleSortState(current: SortState, column: SortColumn): SortState` (`null` or different column -> `{ column, direction: "asc" }`; same column `"asc"` -> `"desc"`; same column `"desc"` -> `null`)
  - `export function sortEntries(entries: HostEntry[], sortState: SortState): HostEntry[]`

- [ ] **Step 1: Write failing unit tests in `src/entryFilters.test.ts`**

Add tests asserting:
1. `cycleSortState(null, "hostname")` -> `{ column: "hostname", direction: "asc" }` -> `"desc"` -> `null`, and clicking `"ip"` from `{ column: "hostname", direction: "desc" }` -> `{ column: "ip", direction: "asc" }`.
2. `sortEntries` with `"ip"` `"asc"` orders `10.0.0.2` before `10.0.0.10` before `192.168.1.1` before `::1`, and `"desc"` reverses IP order.
3. `sortEntries` with `"status"` `"asc"` places `enabled: true` before `enabled: false`, preserving relative file order on ties; `"hostname"` sorts case-insensitively; `"comment"` keeps `null`/blank comments at the bottom in both `"asc"` and `"desc"`; `null` `sortState` returns entries in original order without mutating input.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm.cmd vitest run src/entryFilters.test.ts`
Expected: FAIL with missing `cycleSortState` / `sortEntries`.

- [ ] **Step 3: Implement `cycleSortState` and `sortEntries` in `src/entryFilters.ts`**

Use `canonicalizeIp` to rank IP families (`ipv4: 0`, `ipv6: 1`, `other: 2`), compare IPv4 by 32-bit numeric octets, IPv6 by canonical string, and preserve original index order for ties.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm.cmd vitest run src/entryFilters.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

Run: `git add src/entryFilters.ts src/entryFilters.test.ts; if ($LASTEXITCODE -eq 0) { git commit -m "feat(filters): add view-only table sorting helper with numeric IPv4 ordering" }`

---

### Task 2: Sortable `HostsTable` Headers, `About` Menu Item & `AboutDialog`

**Files:**
- Create: `src/components/dialogs/AboutDialog.tsx`
- Modify: `src/components/HostsTable.tsx`
- Modify: `src/components/AppMenubar.tsx`
- Modify: `src/App.tsx`
- Modify: `src/components/AppHeader.test.tsx`
- Modify: `src/App.test.tsx`

**Interfaces:**
- Consumes: `SortColumn`, `SortState`, `cycleSortState`, `sortEntries` from `@/entryFilters`, `version` from `../../package.json`, `openUrl` from `@tauri-apps/plugin-opener`.
- Produces:
  - `AboutDialog({ onClose: () => void })` in `src/components/dialogs/AboutDialog.tsx`
  - `sortState: SortState` and `onSortChange: (column: SortColumn) => void` props on `HostsTable`
  - `onOpenAbout: () => void` prop and `About` menu trigger right next to `View` (plus `SolidStack Host Editor` title) in `AppMenubar`

- [ ] **Step 1: Write failing tests in `src/components/AppHeader.test.tsx` and `src/App.test.tsx`**

- In `AppHeader.test.tsx`: assert `AppMenubar` shows `SolidStack Host Editor`, renders `About` next to `View`, and invokes `onOpenAbout` on click.
- In `App.test.tsx`:
  1. Clicking `Hostname` header sorts ascending, clicking again sorts descending, third click restores original file order; sorting resets pagination to page 1 and does NOT show `Unsaved changes`.
  2. Clicking `About` in Menubar opens the `About` dialog showing `SolidStack Host Editor`, version `0.1.0`, `Faisal Indrawan`, `https://github.com/isalindrawan`, and `Open Source (MIT)`.

- [ ] **Step 2: Run Vitest to verify new tests fail**

Run: `pnpm.cmd vitest run src/components/AppHeader.test.tsx src/App.test.tsx -t "About|sorts table"`
Expected: FAIL.

- [ ] **Step 3: Implement `AboutDialog.tsx`, update `HostsTable.tsx`, `AppMenubar.tsx`, and `App.tsx`**

- `AboutDialog.tsx`: shadcn `Dialog` displaying `SolidStack Host Editor`, `v{pkg.version}`, description, Developer (`Faisal Indrawan`), clickable GitHub button/link calling `openUrl("https://github.com/isalindrawan")` with `try/catch`, License (`Open Source (MIT)`), and Close button.
- `AppMenubar.tsx`: change brand title to `SolidStack Host Editor`, add clickable `About` button styled cleanly alongside `View` inside the Menubar strip, calling `onOpenAbout`.
- `HostsTable.tsx`: add sortable header buttons on `Status`, `IP Address`, `Hostname`, and `Comment` with `aria-sort` (`"ascending" | "descending" | "none"`) and Lucide `ArrowUpDown` / `ArrowUp` / `ArrowDown` icons.
- `App.tsx`: add `sortState` (reset to `null` on `applyLoadedHosts`), apply `sortEntries(filteredEntries, sortState)` before pagination, reset `currentPage` to `0` on `handleSortChange`, and render `AboutDialog` when `isAboutOpen` is true (blocking global shortcuts while open).

- [ ] **Step 4: Run full frontend tests, production build, and Rust tests**

Run:
1. `pnpm.cmd test`
2. `pnpm.cmd build`
3. `cargo test --manifest-path src-tauri/Cargo.toml --test service_tests`

Expected: All Vitest tests PASS, TypeScript + Vite build PASSES with 0 errors, all 43 Cargo tests PASS.

- [ ] **Step 5: Commit**

Run: `git add src/components/dialogs/AboutDialog.tsx src/components/HostsTable.tsx src/components/AppMenubar.tsx src/App.tsx src/components/AppHeader.test.tsx src/App.test.tsx; if ($LASTEXITCODE -eq 0) { git commit -m "feat: add view-only table sorting, About dialog, and SolidStack branding" }`

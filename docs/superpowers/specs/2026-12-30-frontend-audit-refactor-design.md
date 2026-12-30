# Frontend Audit & Refactor Design

Date: 2026-12-30
Status: Approved
Guideline: `React-Conventions.md` (with `ponytail` and `vercel-react-best-practices`)

---

## 1. Intent & Why

The frontend of **host-editor** (Tauri v2 + React 19 + Vite + TypeScript + Tailwind CSS v4 + Shadcn UI) has grown organically into a feature-rich desktop application with strong TypeScript discipline (no `any`, no `@ts-ignore`) and extensive test coverage (~3,600 lines in `src/App.test.tsx` plus unit/component tests). However, an audit against `React-Conventions.md` identified structural debt that makes ongoing changes harder and riskier:

1. **Monolithic `src/App.tsx` (~1,964 lines)**: holds ~45 `useState` calls, all 25 Tauri `invoke` calls, file open/save dialogs, undo/redo history, backup/restore preview guards, DNS settings & lookup workflows, conflict/duplicate cleanup, table search/filter/sort/pagination/selection, keyboard shortcuts, and 10 dialogs in one file.
2. **Missing layer separation**: no `src/services/`, `src/hooks/`, `src/helpers/`, or `src/constants/`. Feature dialogs (`src/DnsServersDialog.tsx`, `src/BulkUrlPanel.tsx`) sit in `src/` root instead of alongside other dialogs in `src/components/dialogs/`.
3. **Monolithic `src/types.ts` (268 lines)**: mixes all domain API types (`HostsDocument`, `DnsServer`, `BackupEntry`, `AppSettings`, cleanup/import types) with runtime constants (`BUILTIN_DNS_PRESETS`, `DEFAULT_DNS_SERVER_ID`). `React-Conventions.md` prohibits a single ambiguous `types.ts` file and recommends domain-scoped files under `src/types/`.
4. **Duplicated logic**:
   - `getLookupMetaKey` is duplicated in `src/App.tsx` and `src/components/HostsTable.tsx`.
   - IPv4/IPv6 parsing & validation is duplicated between `src/entryFilters.ts` and `src/DnsServersDialog.tsx`.
   - Alert/feedback banner markup is repeated 4 times in `src/App.tsx`.
   - `extractErrorMessage` exists in `src/App.tsx`, while `BulkUrlPanel.tsx` and `App.tsx` (`handleAddSubmit`) inline `err instanceof Error ? err.message : String(err)`.
5. **Performance & React best-practice opportunities (`vercel-react-best-practices`)**:
   - `HostsCodeEditor` bundles CodeMirror 6 eagerly on initial load even though the app opens in Table View (`bundle-dynamic-imports`).
   - The global `keydown` listener in `App.tsx` re-subscribes on every modal open/close and handler change (14 dependencies) instead of using a stable ref pattern (`advanced-event-handler-refs`).
   - `activeSelectedIds` recalculates a `Set` of all entry IDs on every render when `selectedIds.size > 0` and `entries` changes; table/selection state is coupled to top-level `App` re-renders.

The goal of this refactor is to bring the frontend architecture cleanly in line with `React-Conventions.md` using a **pragmatic, high-impact scope** (following `ponytail`: smallest complete change without unnecessary churn or new dependencies) while preserving 100% of existing user-facing behavior and test behavior.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- Slim `src/App.tsx` down to a thin top-level page (~250–350 lines) that composes UI, wires feature hooks, and renders dialogs.
- Extract all Tauri IPC (`invoke`) and file dialog (`open`/`save`) calls into cohesive modules under `src/services/`.
- Split `src/types.ts` into domain-grouped files under `src/types/` and move runtime constants to `src/constants/`.
- Extract pure domain helpers and eliminate duplicated IP validation, `getLookupMetaKey`, and error extraction under `src/helpers/`.
- Extract stateful workflows from `src/App.tsx` into focused custom hooks under `src/hooks/`.
- Relocate `DnsServersDialog.tsx` and `BulkUrlPanel.tsx` under `src/components/dialogs/` and extract repeated status/error banners from `src/App.tsx` into `src/components/StatusBanners.tsx`.
- Apply high-value `vercel-react-best-practices` optimizations (lazy-load CodeMirror editor, stabilize keyboard shortcut listener).
- Keep all existing tests passing and add focused unit tests for extracted helpers where non-trivial logic is consolidated.

### Non-Goals
- **No mass rename of existing component files** from `PascalCase` to `camelCase` (e.g. `HostsTable.tsx`, `AppMenubar.tsx`, `AddEntryDialog.tsx` keep their current filenames to avoid unnecessary churn). New non-component files (`services/`, `hooks/`, `helpers/`, `constants/`, `types/`) use `camelCase`.
- **No new npm/pnpm dependencies** (do not add `react-hook-form`, `zod`, `prettier`, `eslint`, or state libraries).
- **No moving `src/App.tsx` into `src/pages/hostsEditor/index.tsx`**: `src/App.tsx` remains the main page.
- **No React Context layer** replacing component props for `AppMenubar`, `QuickActionBar`, or `HostsTable`.
- **No backend (Rust / `src-tauri/`) changes** and no visual redesign.

### Anti-Goals
- Breaking any existing Tauri IPC command names, payload shapes, keyboard shortcuts, accessibility roles/labels, or unsaved-changes close guards.
- Introducing barrel files (`index.ts` re-exporting siblings), which `React-Conventions.md` and `vercel-react-best-practices` (`bundle-barrel-imports`) explicitly forbid.
- Moving the god-object problem from `App.tsx` into a single giant hook (`useHostsEditor` of 700+ lines).
- Weakening or deleting existing tests to make the refactor pass.

---

## 3. Constraints

- Package manager: `pnpm` only (`pnpm-lock.yaml`). Never run `npm`.
- TypeScript strict mode (`tsconfig.json`: `strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`) must pass via `tsc && vite build`.
- All Vitest tests (`vitest run`) must pass with zero regressions.
- Direct imports only (no barrel `index.ts` files).
- Add a concise comment above every newly created named function explaining its purpose and main mechanism (per `React-Conventions.md`).
- When moving `src/types.ts` and `src/entryFilters.ts`, delete the old files once all imports (including tests) are updated so no duplicate or stale modules remain.

---

## 4. Approaches Considered

### Approach A: Modular Feature-Hooks + Service Layer *(Selected)*
- Split `src/types.ts` into domain files under `src/types/` and constants into `src/constants/`.
- Extract all 27 Tauri `invoke` + dialog calls into 4 thin service files under `src/services/`.
- Extract pure helpers into `src/helpers/` and remove duplicated IP validation, `getLookupMetaKey`, and error extraction.
- Decompose `src/App.tsx` into 7 cohesive custom hooks under `src/hooks/`.
- Relocate `DnsServersDialog.tsx` and `BulkUrlPanel.tsx` into `src/components/dialogs/`, extract `StatusBanners.tsx`, and lazy-load `HostsCodeEditor`.
- **Trade-offs**: Adds ~18–20 small, focused files, but keeps each module cohesive (<200 lines), preserves pure prop-based component APIs and all existing component tests, and avoids adding Context or new dependencies.

### Approach B: Minimalist Extraction (Services + 2–3 Coarse Hooks)
- Extract types, constants, and services, then move `App.tsx` state into only 2–3 large hooks (`useHostsEditor`, `useDnsAndSettings`, `useBackups`).
- **Trade-offs**: Fewer files, faster initial move, but `useHostsEditor` remains ~600–700 lines — relocating the god-component problem rather than solving it.

### Approach C: `src/pages/hostsEditor/` + React Context
- Move the main view to `src/pages/hostsEditor/index.tsx` and replace prop passing to `AppMenubar`, `QuickActionBar`, and `HostsTable` with React Context providers.
- **Trade-offs**: Shorter prop lists, but increases re-render surface unless contexts are split carefully and requires rewriting component tests that currently test components cleanly via props.

**Why Approach A was selected**: Best balance of `React-Conventions.md` compliance, `ponytail` pragmatism, test stability, and long-term maintainability, with `src/App.tsx` staying as the main page.

---

## 5. Architecture & Target Structure

### 5.1 Target Directory Layout

```txt
src/
  App.tsx                                 # Thin main page (~250-350 lines): wires hooks, banners, view, dialogs
  main.tsx
  index.css
  constants/
    dnsPresets.ts                         # DEFAULT_DNS_SERVER_ID, BUILTIN_DNS_PRESETS
    editor.ts                             # PAGE_SIZE
  types/
    hostsApi.ts                           # HostEntry, HostsNode, HostsDocument, LoadedHosts, SavedHosts, UpsertAction, UpsertResult, ValidationField, ValidationError, SaveError, RawSyntaxError, ParseRawResult, ImportHostsPreview, Dedup*, Duplicate*, Conflict*, ResolveConflictsResult, IpFamily
    dnsApi.ts                             # DnsProtocol, DnsServer, DnsARecord, DnsLookupResult, DnsFlushResult, LookupMetadata
    backupApi.ts                          # BackupEntry, BackupContent, RestoredBackup
    settingsApi.ts                        # ThemePreference, AppSettings
    editorState.ts                        # EditorView, DocumentHistory, IpPickerState, FeedbackBanner, QuickFilter, DuplicateStatus, EntryIssueFlags, FilterCounts, SortColumn, SortDirection, SortState, EditDraft, BulkReadyEntry, PendingUnsavedAction
  services/
    hostsService.ts                       # Tauri invoke + file dialog wrappers for hosts load/save/export/import/parse/serialize/upsert/duplicates/conflicts
    dnsService.ts                         # Tauri invoke wrappers for list_dns_presets, flush_dns, lookup_dns_single, lookup_dns_bulk
    backupService.ts                      # Tauri invoke wrappers for create_backup, list_backups, read_backup, restore_backup
    settingsService.ts                    # Tauri invoke wrappers for load_settings, save_settings
  helpers/
    errorUtils.ts                         # extractErrorMessage, isValidationSaveError
    ipUtils.ts                            # parseIpv4Canonical, parseIpv6Canonical, canonicalizeIp, isValidIpv4, isValidIpv6, isValidHostname, isValidPort
    hostsFilters.ts                       # (moved from src/entryFilters.ts) normalizeHostname, getEntryIssueFlagsMap, computeFilterCounts, filterEntries, mergeImportedDocument, cycleSortState, sortEntries (reusing ipUtils)
    hostsDocument.ts                      # normalizeLineEndings, documentsEqual, getLookupMetaKey, isEditableTarget, resolveTheme
    dnsValidation.ts                      # validateCustomDnsServerInput (extracted from DnsServersDialog, reusing ipUtils)
  hooks/
    useAppSettings.ts                     # themePreference, resolvedTheme (with matchMedia), autoFlushDns, builtin/custom/selected DNS servers, persistSettings, handleFlushDns
    useHostsDocument.ts                   # fileMeta, savedDocument, history (undo/redo), rawText/rawBaselineText/rawSyntaxErrors, viewMode, syncingView, saving, validationErrors, saveError, isDirty, applyLoadedHosts, commitDocument, load/open/save/saveAs/import/export, close guard, PendingUnsavedAction handlers
    useBackupRestore.ts                   # backingUp, isRestoreOpen, backups, loadingBackups, selectedBackupId, backupPreview, loadingPreview, restoringBackup, restoreError, request sequence guard, manual backup & restore handlers
    useDnsLookup.ts                       # lookupMetaByEntryId, feedbackBanner, URL modal state, ipPicker, relookupEntryId, single/bulk/relookup/pickIp handlers
    useHostsCleanup.ts                    # duplicatesPreview, loadingDuplicates, conflictsPreview, loadingConflicts, cleanupNotice, preview & confirm handlers
    useTableSelection.ts                  # searchQuery (+ useDeferredValue), activeFilter, sortState, currentPage, selectedIds, editDraft, derived entries/issueFlags/filterCounts/visibleEntries/pagedEntries/errorsByEntryId, inline edit & bulk toggle/delete handlers
    useAppShortcuts.ts                    # Stable global Ctrl/Cmd + S/O/Z/Y listener using ref-stored latest handlers
  components/
    AppMenubar.tsx                        # Existing (update type imports)
    QuickActionBar.tsx                    # Existing (update type imports)
    HostsTable.tsx                        # Existing (update imports, reuse getLookupMetaKey from helpers/hostsDocument)
    HostsCodeEditor.tsx                   # Existing (update type imports; lazy-loaded from App.tsx)
    StatusBanners.tsx                     # New: consolidates loading, load error, feedbackBanner, statusNotice, validation/raw/save error, and cleanupNotice alerts
    dialogs/
      DnsServersDialog.tsx                # Moved from src/DnsServersDialog.tsx; imports validateCustomDnsServerInput from helpers/dnsValidation
      BulkUrlPanel.tsx                    # Moved from src/BulkUrlPanel.tsx; uses dnsService + extractErrorMessage
      AddEntryDialog.tsx                  # Existing
      AddFromUrlDialog.tsx                # Existing (update BulkUrlPanel & type imports)
      IpPickerDialog.tsx                  # Existing (update type imports)
      RemoveDuplicatesDialog.tsx          # Existing (update type imports)
      ResolveConflictsDialog.tsx          # Existing (update type imports)
      ImportHostsDialog.tsx               # Existing (update type imports)
      RestoreBackupDialog.tsx             # Existing (update type imports)
      UnsavedChangesDialog.tsx            # Existing (update type imports)
      AboutDialog.tsx                     # Existing
    ui/                                   # Unchanged Shadcn primitives
```

### 5.2 Key Behavioral & Wiring Decisions

1. **Startup initialization (`App.tsx`)**:
   - Keep the parallel `Promise.allSettled([loadHosts(), loadSettings(), listDnsPresets()])` startup flow (`async-parallel` in `vercel-react-best-practices`), hydrating `useAppSettings` and `useHostsDocument` together in one effect so there are no extra sequential waterfalls.
2. **Cross-hook coordination (explicit callbacks, no Context)**:
   - `App.tsx` owns the top-level `statusNotice` state (or passes a `setStatusNotice` setter) so `useHostsDocument`, `useAppSettings` (`flush_dns`), `useBackupRestore`, and `useHostsCleanup` can surface notices consistently without circular hook dependencies.
   - `useHostsDocument` exposes `commitDocument`, `applyLoadedHosts`, `syncRawToDocument`, `syncRawFromDocument`, and `requestUnsavedGuard(action)` (or `onOpenRestore` trigger) so `useBackupRestore`, `useDnsLookup`, `useHostsCleanup`, and `useTableSelection` operate on the single source of truth for `history.present`.
   - `AddEntryDialog` form state (`isAddOpen`, `addIp`, `addHostname`, `addComment`, `addError`, `submittingAdd`) stays small and self-contained — either in a tiny `useAddEntryDialog` hook or inside `useHostsDocument`/`App.tsx` (builder's call, keeping `App.tsx` thin).
3. **CodeMirror lazy loading (`bundle-dynamic-imports`)**:
   - Load `HostsCodeEditor` via `React.lazy(() => import("@/components/HostsCodeEditor").then((m) => ({ default: m.HostsCodeEditor })))` wrapped in `<Suspense fallback={...}>` when `viewMode === "raw"`.
   - Verify that `App.test.tsx` tests switching to Text View still pass cleanly (since Vitest resolves dynamic imports asynchronously, `waitFor` / `findByRole` compatibility must be verified; if any existing test uses synchronous `getByRole` immediately after tab click without awaiting the lazy chunk, keep a clean fallback or verify whether lazy loading breaks any existing sync test assertion before committing).
4. **Stable keyboard shortcut listener (`advanced-event-handler-refs`)**:
   - `useAppShortcuts` stores the latest `isBlocked` flag and action callbacks in a `useRef` updated on render, and registers `window.addEventListener("keydown", ...)` once on mount (`[]` deps) to avoid teardown/re-registration on every state transition.
5. **Single source of truth for IP & DNS validation**:
   - `src/helpers/ipUtils.ts` provides shared IPv4/IPv6 canonicalization and validation used by both `src/helpers/hostsFilters.ts` and `src/helpers/dnsValidation.ts`.
   - Note: `src/App.test.tsx` currently imports `validateCustomDnsServerInput` from `./DnsServersDialog`; update that import to `@/helpers/dnsValidation` (and update `src/entryFilters.test.ts` → `src/helpers/hostsFilters.test.ts` or update its import path).

---

## 6. Verification Strategy

- Run TypeScript type check & production build: `pnpm build` (or `pnpm.cmd build` on Windows if `pnpm.ps1` execution policy blocks).
- Run full Vitest test suite: `pnpm test` (or `pnpm.cmd test`).
- Verify all existing test suites pass without weakening assertions:
  - `src/App.test.tsx`
  - `src/helpers/hostsFilters.test.ts` (moved/updated from `src/entryFilters.test.ts`)
  - `src/components/AppHeader.test.tsx`
  - `src/components/HostsCodeEditor.test.tsx`
  - `src/components/dialogs/CleanupAndFileDialogs.test.tsx`
  - `src/components/dialogs/EntryAndDnsDialogs.test.tsx`
  - `src/components/ui/pagination-utils.test.ts`
- Add targeted unit tests for `src/helpers/ipUtils.ts` / `src/helpers/dnsValidation.ts` / `src/helpers/errorUtils.ts` where non-trivial shared logic is newly consolidated.

---

## 7. Left to the Builder

- Exact placement of the small `AddEntryDialog` state (tiny hook vs. inside `useHostsDocument` vs. local to `App.tsx`) as long as `App.tsx` remains thin (~250–350 lines).
- Internal implementation details and JSDoc/comment wording above newly created functions.
- Whether `src/entryFilters.test.ts` is moved to `src/helpers/hostsFilters.test.ts` or kept in place with updated imports.
- Exact fallback UI markup inside `<Suspense>` for `HostsCodeEditor` (and deciding whether to keep `HostsCodeEditor` eager if any existing synchronous test in `App.test.tsx` breaks without modifying test semantics).

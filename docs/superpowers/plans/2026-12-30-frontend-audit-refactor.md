# Frontend Audit & Refactor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Refactor the host-editor React frontend to conform to `React-Conventions.md` (with `ponytail` and `vercel-react-best-practices`) by splitting `src/App.tsx` (~1,964 lines) and `src/types.ts` into cohesive types, constants, helpers, Tauri IPC services, custom hooks, and dialog/banner components without changing any user-facing behavior.

**Architecture:** Extract bottom-up in 6 independently testable steps: (1) domain types + constants, (2) pure helpers deduplicating IP/DNS validation and error handling, (3) Tauri IPC + dialog services + dialog file relocation, (4–5) 7 focused custom hooks replacing inline state/handlers in `src/App.tsx`, and (6) `StatusBanners` extraction + `HostsCodeEditor` lazy loading. `src/App.tsx` remains the thin top-level page (~250–350 lines) using explicit prop passing and callback wiring (no React Context, no barrel files).

**Tech Stack:** React 19, TypeScript 6 (strict), Vite 8, Tauri v2 (`@tauri-apps/api`, `@tauri-apps/plugin-dialog`), Tailwind CSS v4, Shadcn UI (Radix), CodeMirror 6, Vitest 5 + Testing Library, `pnpm`.

**Spec:** [2026-12-30-frontend-audit-refactor-design.md](file:///D:/Projects/host-editor/docs/superpowers/specs/2026-12-30-frontend-audit-refactor-design.md)

## Global Constraints

- Package manager is `pnpm` only (`pnpm-lock.yaml`); never run `npm` and do not add new dependencies.
- Keep existing component filenames in `PascalCase`; name all new non-component files (`types/`, `constants/`, `services/`, `helpers/`, `hooks/`) in `camelCase`.
- No barrel exports (`index.ts` re-exporting sibling modules); import every module directly from its source file.
- `src/App.tsx` remains the main page; do not move it to `src/pages/` and do not add React Context for component props.
- Add a concise comment above every newly created named function explaining its purpose and main mechanism.
- Zero `any`, zero `@ts-ignore`, and TypeScript strict checks (`tsc --noEmit` / `pnpm build`) plus full Vitest suite (`vitest run`) must pass at the end of every task.
- Note on Windows PowerShell: if `pnpm` is blocked by execution policy or sandbox canonicalization, run `.\node_modules\.bin\vitest.cmd run` and `.\node_modules\.bin\tsc.cmd --noEmit` / `.\node_modules\.bin\vite.cmd build`.

## Review Focus

1. **IPv4 leading zeros & IPv4-mapped IPv6 canonicalization (`01.2.3.4`, `::ffff:127.0.0.1`)**: When unifying IP validation between `hostsFilters.ts` and `dnsValidation.ts` into `ipUtils.ts`, leading-zero octets must remain rejected and IPv4-mapped IPv6 must still canonicalize to `::ffff:a.b.c.d` (pinned in Task 2).
2. **Stale async backup preview overwrite**: Rapidly selecting backup A then backup B while A is still loading must ignore A's late response and keep B's preview & loading state intact via `backupPreviewReqIdRef` (pinned in Task 4 + existing `App.test.tsx`).
3. **Keyboard shortcut listener with stale closure state**: Moving `keydown` to a single-mount `useEffect` with `useRef` in `useAppShortcuts` must still read the latest `isBlocked` modal flags and latest `handleSaveClick`/`handleUndo`/`handleRedo` without missing updates (pinned in Task 4 + existing `App.test.tsx`).
4. **Unsaved changes guard on raw-view edits & window close**: `isDirtyRef` in `useHostsDocument` must reflect both document edits and unsynced raw-text edits so `onCloseRequested`, Open, and Restore still trigger `UnsavedChangesDialog` (pinned in Task 5 + existing `App.test.tsx`).
5. **Lazy-loaded `HostsCodeEditor` in Text View tests**: Switching to Text View via `React.lazy` resolves asynchronously; if any existing synchronous test in `App.test.tsx` queries CodeMirror immediately without `findByRole`/`waitFor`, verify before keeping `React.lazy` so no existing test is weakened (pinned in Task 6).

---

### Task 1: Split `src/types.ts` into `src/types/` and extract `src/constants/`

**Files:**
- Create: `src/types/hostsApi.ts`, `src/types/dnsApi.ts`, `src/types/backupApi.ts`, `src/types/settingsApi.ts`, `src/types/editorState.ts`
- Create: `src/constants/dnsPresets.ts`, `src/constants/editor.ts`
- Modify: `src/App.tsx`, `src/BulkUrlPanel.tsx`, `src/DnsServersDialog.tsx`, `src/entryFilters.ts`, `src/components/AppMenubar.tsx`, `src/components/QuickActionBar.tsx`, `src/components/HostsTable.tsx`, `src/components/HostsCodeEditor.tsx`, `src/components/dialogs/AddFromUrlDialog.tsx`, `src/components/dialogs/ImportHostsDialog.tsx`, `src/components/dialogs/IpPickerDialog.tsx`, `src/components/dialogs/RemoveDuplicatesDialog.tsx`, `src/components/dialogs/ResolveConflictsDialog.tsx`, `src/components/dialogs/RestoreBackupDialog.tsx`, `src/components/dialogs/UnsavedChangesDialog.tsx`, `src/App.test.tsx`, `src/entryFilters.test.ts`, `src/components/dialogs/CleanupAndFileDialogs.test.tsx`, `src/components/dialogs/EntryAndDnsDialogs.test.tsx`
- Delete: `src/types.ts`

**Interfaces:**
- Consumes: existing definitions in `src/types.ts`, `src/entryFilters.ts`, `src/components/HostsTable.tsx`, `src/BulkUrlPanel.tsx`, `src/components/dialogs/UnsavedChangesDialog.tsx`
- Produces:
  - `src/types/hostsApi.ts`: `HostEntry`, `HostsNode`, `HostsDocument`, `LoadedHosts`, `UpsertAction`, `UpsertResult`, `SavedHosts`, `ValidationField`, `ValidationError`, `SaveError`, `RawSyntaxError`, `ParseRawResult`, `DedupRemovalReason`, `DedupRemovedEntry`, `DedupGroup`, `DedupPreview`, `IpFamily`, `DuplicateRemovalReason`, `DuplicateRemovedEntry`, `DuplicateGroup`, `DuplicatesPreview`, `ConflictIpOption`, `ConflictGroup`, `ConflictsPreview`, `ConflictResolutionChoice`, `ResolveConflictsResult`, `ImportHostsPreview`
  - `src/types/dnsApi.ts`: `DnsProtocol`, `DnsServer`, `DnsARecord`, `DnsLookupResult`, `DnsFlushResult`, `LookupMetadata`
  - `src/types/backupApi.ts`: `BackupEntry`, `BackupContent`, `RestoredBackup`
  - `src/types/settingsApi.ts`: `ThemePreference`, `AppSettings`
  - `src/types/editorState.ts`: `EditorView`, `DocumentHistory`, `IpPickerState`, `FeedbackBanner`, `QuickFilter`, `DuplicateStatus`, `EntryIssueFlags`, `FilterCounts`, `SortColumn`, `SortDirection`, `SortState`, `EditDraft`, `BulkReadyEntry`, `PendingUnsavedAction`, `FileMeta`
  - `src/constants/dnsPresets.ts`: `DEFAULT_DNS_SERVER_ID`, `BUILTIN_DNS_PRESETS`
  - `src/constants/editor.ts`: `PAGE_SIZE = 200`

- [ ] **Step 1: Create the 5 domain type files under `src/types/` and 2 constant files under `src/constants/`**

Move each type verbatim from `src/types.ts` (plus `DocumentHistory`, `IpPickerState`, `FeedbackBanner`, `FileMeta` from `App.tsx`, `EditDraft` from `HostsTable.tsx`, `BulkReadyEntry` from `BulkUrlPanel.tsx`, `PendingUnsavedAction` from `UnsavedChangesDialog.tsx`, and filter/sort types from `entryFilters.ts`) into its corresponding file in `src/types/`. Move `DEFAULT_DNS_SERVER_ID` and `BUILTIN_DNS_PRESETS` to `src/constants/dnsPresets.ts`, and `PAGE_SIZE = 200` to `src/constants/editor.ts`. Do not create `src/types/index.ts`.

- [ ] **Step 2: Update all imports across `src/` and tests, then delete `src/types.ts`**

Replace every `from "@/types"` and `from "./types"` with direct imports from `@/types/<domain>` and `@/constants/dnsPresets` / `@/constants/editor`. Delete `src/types.ts` and remove duplicate local type definitions from `App.tsx`, `HostsTable.tsx`, `BulkUrlPanel.tsx`, `UnsavedChangesDialog.tsx`, and `entryFilters.ts`.

- [ ] **Step 3: Verify type-check and full test suite pass**

Run: `.\node_modules\.bin\tsc.cmd --noEmit; .\node_modules\.bin\vitest.cmd run`
Expected: `tsc` exits 0 with no errors; all Vitest test files pass.

- [ ] **Step 4: Commit (if git write is available; otherwise proceed to Task 2)**

```bash
git add src/types src/constants src/
git commit -m "refactor: split types into domain modules and extract constants"
```

---

### Task 2: Extract shared pure helpers (`src/helpers/`) and remove duplication

**Files:**
- Create: `src/helpers/errorUtils.ts`, `src/helpers/ipUtils.ts`, `src/helpers/hostsDocument.ts`, `src/helpers/dnsValidation.ts`, `src/helpers/hostsFilters.ts`, `src/helpers/helpers.test.ts`
- Move: `src/entryFilters.test.ts` → `src/helpers/hostsFilters.test.ts`
- Modify: `src/App.tsx`, `src/components/HostsTable.tsx`, `src/DnsServersDialog.tsx`, `src/BulkUrlPanel.tsx`, `src/App.test.tsx`
- Delete: `src/entryFilters.ts`

**Interfaces:**
- Consumes: `@/types/hostsApi`, `@/types/dnsApi`, `@/types/settingsApi`, `@/types/editorState`
- Produces:
  - `src/helpers/errorUtils.ts`:
    - `isValidationSaveError(err: unknown): err is { kind: "validation"; errors: ValidationError[] }`
    - `extractErrorMessage(err: unknown): string`
  - `src/helpers/ipUtils.ts`:
    - `parseIpv4Canonical(trimmed: string): string | null`
    - `parseIpv6Canonical(trimmed: string): string | null`
    - `canonicalizeIp(ip: string): { canonicalIp: string; family: IpFamily }`
    - `isValidIpv4(value: string): boolean`
    - `isValidIpv6(value: string): boolean`
    - `isValidPort(portStr: string): boolean`
    - `isValidHostname(host: string): boolean`
  - `src/helpers/hostsDocument.ts`:
    - `getLookupMetaKey(id: string, ip: string, hostname: string): string`
    - `getSystemTheme(): "dark" | "light"`
    - `resolveTheme(preference: ThemePreference): "dark" | "light"`
    - `normalizeLineEndings(text: string): string`
    - `documentsEqual(a: HostsDocument, b: HostsDocument): boolean`
    - `isEditableTarget(target: EventTarget | null): boolean`
  - `src/helpers/dnsValidation.ts`:
    - `validateCustomDnsServerInput(name: string, protocol: DnsProtocol, endpoint: string): string | null`
  - `src/helpers/hostsFilters.ts`:
    - `normalizeHostname`, `canonicalizeIp` (re-imported from `ipUtils`), `getEntryIssueFlagsMap`, `computeFilterCounts`, `filterEntries`, `mergeImportedDocument`, `cycleSortState`, `sortEntries`

- [ ] **Step 1: Write unit tests in `src/helpers/helpers.test.ts` covering shared IP, DNS validation, error extraction, and document helpers**

```ts
import { describe, expect, it } from "vitest";
import { extractErrorMessage, isValidationSaveError } from "@/helpers/errorUtils";
import { canonicalizeIp, isValidIpv4, isValidIpv6 } from "@/helpers/ipUtils";
import { validateCustomDnsServerInput } from "@/helpers/dnsValidation";
import { documentsEqual, getLookupMetaKey, normalizeLineEndings } from "@/helpers/hostsDocument";

describe("shared helpers", () => {
  it("rejects leading-zero IPv4 and canonicalizes IPv4-mapped IPv6", () => {
    expect(isValidIpv4("01.2.3.4")).toBe(false);
    expect(isValidIpv4("127.0.0.1")).toBe(true);
    expect(canonicalizeIp("::ffff:127.0.0.1")).toEqual({
      canonicalIp: "::ffff:127.0.0.1",
      family: "ipv6",
    });
    expect(isValidIpv6("2001:db8::1")).toBe(true);
    expect(isValidIpv6("2001:::1")).toBe(false);
  });

  it("validates custom DoH and UDP/TCP DNS endpoints", () => {
    expect(validateCustomDnsServerInput("My DNS", "doh", "https://dns.example.com/dns-query")).toBeNull();
    expect(validateCustomDnsServerInput("My DNS", "doh", "http://dns.example.com")).toMatch(/https:\/\//i);
    expect(validateCustomDnsServerInput("My DNS", "udp_tcp", "1.1.1.1:53")).toBeNull();
    expect(validateCustomDnsServerInput("My DNS", "udp_tcp", "1.1.1.1:99999")).toMatch(/1 and 65535/);
  });

  it("extracts messages from strings, Errors, objects, and detects validation errors", () => {
    expect(extractErrorMessage("boom")).toBe("boom");
    expect(extractErrorMessage(new Error("err"))).toBe("err");
    expect(extractErrorMessage({ message: "ipc fail" })).toBe("ipc fail");
    expect(isValidationSaveError({ kind: "validation", errors: [] })).toBe(true);
    expect(isValidationSaveError({ kind: "io", message: "x" })).toBe(false);
  });

  it("normalizes CRLF, builds lookup keys, and compares documents", () => {
    expect(normalizeLineEndings("a\r\nb\r\n")).toBe("a\nb\n");
    expect(getLookupMetaKey("entry-1", "127.0.0.1", "localhost")).toBe("entry-1:127.0.0.1:localhost");
    expect(documentsEqual({ nodes: [] }, { nodes: [] })).toBe(true);
  });
});
```

- [ ] **Step 2: Run the new test to verify it fails**

Run: `.\node_modules\.bin\vitest.cmd run src/helpers/helpers.test.ts`
Expected: FAIL because helper modules do not exist yet.

- [ ] **Step 3: Implement `errorUtils.ts`, `ipUtils.ts`, `hostsDocument.ts`, `dnsValidation.ts`, and `hostsFilters.ts`**

Create each module with concise comments above every named function. Ensure `isValidIpv4` delegates to `parseIpv4Canonical(value) !== null` and `isValidIpv6` validates strict IPv6 syntax without duplicating parsing rules. Keep `validateCustomDnsServerInput` error messages identical to the existing ones in `DnsServersDialog.tsx`.

- [ ] **Step 4: Update callers (`App.tsx`, `HostsTable.tsx`, `DnsServersDialog.tsx`, `BulkUrlPanel.tsx`, `App.test.tsx`), move `entryFilters.test.ts` to `src/helpers/hostsFilters.test.ts`, and delete `src/entryFilters.ts`**

Replace local `getLookupMetaKey` in `HostsTable.tsx` and `App.tsx`, local `validateCustomDnsServerInput` + IP helpers in `DnsServersDialog.tsx`, inline error formatting in `BulkUrlPanel.tsx` and `App.tsx`, and import `validateCustomDnsServerInput` from `@/helpers/dnsValidation` in `App.test.tsx`.

- [ ] **Step 5: Run tests and type-check**

Run: `.\node_modules\.bin\tsc.cmd --noEmit; .\node_modules\.bin\vitest.cmd run`
Expected: PASS across all test suites including `src/helpers/helpers.test.ts` and `src/helpers/hostsFilters.test.ts`.

---

### Task 3: Extract Tauri IPC services (`src/services/`) and relocate root dialogs

**Files:**
- Create: `src/services/hostsService.ts`, `src/services/dnsService.ts`, `src/services/backupService.ts`, `src/services/settingsService.ts`
- Move: `src/DnsServersDialog.tsx` → `src/components/dialogs/DnsServersDialog.tsx`
- Move: `src/BulkUrlPanel.tsx` → `src/components/dialogs/BulkUrlPanel.tsx`
- Modify: `src/App.tsx`, `src/components/dialogs/AddFromUrlDialog.tsx`, `src/App.test.tsx`

**Interfaces:**
- Consumes: `@tauri-apps/api/core`, `@tauri-apps/plugin-dialog`, `@/types/*`
- Produces:
  - `src/services/hostsService.ts`:
    - `loadHosts(path?: string): Promise<LoadedHosts>`
    - `serializeHosts(document: HostsDocument): Promise<string>`
    - `parseRawHosts(rawText: string): Promise<ParseRawResult>`
    - `saveHosts(path: string, document: HostsDocument, flushDns: boolean): Promise<SavedHosts>`
    - `exportHosts(path: string, document: HostsDocument): Promise<string>`
    - `readHostsForImport(path: string): Promise<ImportHostsPreview>`
    - `upsertHostEntry(document: HostsDocument, ip: string, hostname: string, comment: string | null): Promise<UpsertResult>`
    - `previewDuplicates(document: HostsDocument): Promise<DuplicatesPreview>`
    - `previewConflicts(document: HostsDocument): Promise<ConflictsPreview>`
    - `resolveConflicts(document: HostsDocument, choices: ConflictResolutionChoice[]): Promise<ResolveConflictsResult>`
    - `openHostsFileDialog(title: string): Promise<string | null>`
    - `saveHostsFileDialog(title: string, defaultPath?: string): Promise<string | null>`
  - `src/services/dnsService.ts`:
    - `listDnsPresets(): Promise<DnsServer[]>`
    - `flushDns(): Promise<DnsFlushResult>`
    - `lookupDnsSingle(input: string, server: DnsServer): Promise<DnsLookupResult>`
    - `lookupDnsBulk(inputs: string[], server: DnsServer): Promise<DnsLookupResult[]>`
  - `src/services/backupService.ts`:
    - `createBackup(path: string): Promise<BackupEntry>`
    - `listBackups(): Promise<BackupEntry[]>`
    - `readBackup(backupId: string): Promise<BackupContent>`
    - `restoreBackup(backupId: string): Promise<RestoredBackup>`
  - `src/services/settingsService.ts`:
    - `loadSettings(): Promise<AppSettings>`
    - `saveSettings(settings: AppSettings): Promise<AppSettings>`

- [ ] **Step 1: Create the 4 service modules under `src/services/`**

Wrap each `invoke<T>(...)` and `open`/`save` dialog call verbatim without altering command names or payload keys. Add a concise comment above each exported function.

- [ ] **Step 2: Move `DnsServersDialog.tsx` and `BulkUrlPanel.tsx` into `src/components/dialogs/`**

Update `BulkUrlPanel.tsx` to call `lookupDnsBulk` / `lookupDnsSingle` from `@/services/dnsService` and `extractErrorMessage` from `@/helpers/errorUtils`. Update imports in `AddFromUrlDialog.tsx`, `App.tsx`, and any tests.

- [ ] **Step 3: Replace all direct `invoke` / `open` / `save` calls in `src/App.tsx` with service calls**

Remove `@tauri-apps/api/core` and `@tauri-apps/plugin-dialog` imports from `src/App.tsx`.

- [ ] **Step 4: Run type-check and full test suite**

Run: `.\node_modules\.bin\tsc.cmd --noEmit; .\node_modules\.bin\vitest.cmd run`
Expected: PASS across all tests; zero direct `invoke(` calls remain outside `src/services/`.

---

### Task 4: Extract `useAppSettings`, `useBackupRestore`, `useHostsCleanup`, and `useAppShortcuts`

**Files:**
- Create: `src/hooks/useAppSettings.ts`, `src/hooks/useBackupRestore.ts`, `src/hooks/useHostsCleanup.ts`, `src/hooks/useAppShortcuts.ts`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `@/services/settingsService`, `@/services/dnsService`, `@/services/backupService`, `@/services/hostsService`, `@/helpers/errorUtils`, `@/helpers/hostsDocument`, `@/constants/dnsPresets`, `@/types/*`
- Produces:
  - `useAppSettings({ onStatusNotice })` → `{ themePreference, resolvedTheme, autoFlushDns, flushingDns, builtinDnsServers, customDnsServers, selectedDnsServer, dohServers, udpServers, hydrateSettings, handleThemeChange, handleAutoFlushChange, handleDnsServerChange, handleSaveCustomDnsServers, handleFlushDns }`
  - `useBackupRestore({ fileMeta, saving, isDirty, onRequireUnsavedAction, onRestoredHosts, onStatusNotice })` → `{ backingUp, isRestoreOpen, backups, loadingBackups, selectedBackupId, backupPreview, loadingPreview, restoringBackup, restoreError, performOpenRestore, handleManualBackupClick, handleOpenRestore, handleCloseRestore, loadBackupPreview, handleConfirmRestore }`
  - `useHostsCleanup({ currentDocument, onBeforeCleanup, onCommitDocument, onError, onStatusNotice })` → `{ duplicatesPreview, loadingDuplicates, conflictsPreview, loadingConflicts, cleanupNotice, clearCleanupState, dismissCleanupNotice, handleRemoveDuplicatesClick, handleConfirmDuplicates, closeDuplicatesPreview, handleResolveConflictsClick, handleConfirmResolveConflicts, closeConflictsPreview }`
  - `useAppShortcuts({ isBlocked, onSave, onOpen, onUndo, onRedo })` → `void` (registers `window` `keydown` listener once via `useRef` storing latest options)

- [ ] **Step 1: Implement `src/hooks/useAppSettings.ts`**

Move theme preference, `matchMedia` dark-mode effect, `autoFlushDns`, `flushingDns`, DNS server lists (`builtinDnsServers`, `customDnsServers`, `selectedDnsServerId`, derived `selectedDnsServer`/`dohServers`/`udpServers`), `hydrateSettings(settings, presets)`, `persistSettings`, and `handleFlushDns`.

- [ ] **Step 2: Implement `src/hooks/useBackupRestore.ts`**

Move backup/restore state and `backupPreviewReqIdRef` sequence guard verbatim so stale `readBackup` responses cannot overwrite a newer selection.

- [ ] **Step 3: Implement `src/hooks/useHostsCleanup.ts`**

Move duplicate preview/confirm, conflict preview/resolve, and `cleanupNotice` state and handlers.

- [ ] **Step 4: Implement `src/hooks/useAppShortcuts.ts`**

Store `{ isBlocked, onSave, onOpen, onUndo, onRedo }` in a `useRef` updated on render, and attach `window.addEventListener("keydown", ...)` in a single `useEffect(..., [])` using `isEditableTarget` from `@/helpers/hostsDocument`.

- [ ] **Step 5: Wire all 4 hooks into `src/App.tsx` and remove the moved state/handlers**

Keep startup initialization calling `hydrateSettings` from the existing `Promise.allSettled` effect.

- [ ] **Step 6: Verify type-check and full test suite pass**

Run: `.\node_modules\.bin\tsc.cmd --noEmit; .\node_modules\.bin\vitest.cmd run`
Expected: PASS across all tests (including backup race guard, cleanup, theme, DNS settings, and keyboard shortcuts tests in `App.test.tsx`).

---

### Task 5: Extract `useHostsDocument`, `useDnsLookup`, and `useTableSelection`

**Files:**
- Create: `src/hooks/useHostsDocument.ts`, `src/hooks/useDnsLookup.ts`, `src/hooks/useTableSelection.ts`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `@/services/hostsService`, `@/services/dnsService`, `@/helpers/hostsDocument`, `@/helpers/hostsFilters`, `@/helpers/errorUtils`, `@/constants/editor`, `@/types/*`, `@tauri-apps/api/window`
- Produces:
  - `useHostsDocument({ autoFlushDns, onStatusNotice, onResetDependentState, onAfterCommit, onRunRestoreAction })` → `{ fileMeta, history, loading, setLoading, error, setError, saving, validationErrors, saveError, setSaveError, pendingUnsavedAction, setPendingUnsavedAction, importPreview, setImportPreview, viewMode, rawText, setRawText, rawSyntaxErrors, setRawSyntaxErrors, syncingView, isDirty, canUndo, canRedo, applyLoadedHosts, loadHostsFile, commitDocument, syncRawFromDocument, syncRawToDocument, handleSwitchToRaw, handleSwitchToTable, handleUndo, handleRedo, handleSaveClick, handleOpenClick, handleSaveAsClick, handleExportClick, handleImportClick, handleConfirmImportMerge, handleConfirmImportReplace, handleUnsavedCancel, handleUnsavedDiscard, handleUnsavedSave, addEntryState & handlers }`
  - `useDnsLookup({ currentDocument, selectedDnsServer, onCommitDocument, onBeforeOpenUrlModal })` → `{ lookupMetaByEntryId, clearLookupMeta, feedbackBanner, dismissFeedbackBanner, isUrlModalOpen, urlModalMode, setUrlModalMode, urlInput, setUrlInput, urlLookupLoading, bulkApplying, urlLookupError, ipPicker, closeIpPicker, relookupEntryId, handleOpenUrlModal, handleCloseUrlModal, handleApplyBulkEntries, handleUrlLookupSubmit, handlePickIp, handleRelookupRow }`
  - `useTableSelection({ currentDocument, validationErrors, onCommitDocument })` → `{ entries, issueFlagsByEntryId, filterCounts, visibleEntries, pagedEntries, totalPages, safePage, searchQuery, activeFilter, sortState, activeSelectedIds, allVisibleSelected, someVisibleSelected, editDraft, setEditDraft, errorsByEntryId, resetTableState, handleSearchChange, handleFilterChange, handleSortChange, setCurrentPage, handleToggleRowSelect, handleToggleSelectAllVisible, clearSelection, handleBulkSetEnabled, handleBulkDelete, handleToggleEntry, handleDeleteEntry, handleStartEdit, handleSaveEdit }`

- [ ] **Step 1: Implement `src/hooks/useHostsDocument.ts`**

Move document/fileMeta/history/raw-view/save/import/export/unsaved-close-guard state (including `isDirtyRef` for `getCurrentWindow().onCloseRequested`) and Add Entry dialog state/handlers. Preserve exact behavior for raw-mode undo, syntax error clearing, and dirty detection.

- [ ] **Step 2: Implement `src/hooks/useDnsLookup.ts`**

Move `lookupMetaByEntryId`, `feedbackBanner`, URL lookup modal, `ipPicker`, `relookupEntryId`, `applyResolvedIp`, `applyRelookupIp`, `handleApplyBulkEntries`, `handleUrlLookupSubmit`, `handlePickIp`, and `handleRelookupRow`.

- [ ] **Step 3: Implement `src/hooks/useTableSelection.ts`**

Move search (`useDeferredValue`), filter, sort, pagination (`PAGE_SIZE`), bulk selection, inline edit draft, `errorsByEntryId`, and entry mutation handlers (`handleToggleEntry`, `handleDeleteEntry`, `handleSaveEdit`, `handleBulkSetEnabled`, `handleBulkDelete`).

- [ ] **Step 4: Wire all 3 hooks into `src/App.tsx`**

Verify that `applyLoadedHosts` resets table selection, cleanup state, and lookup metadata via `onResetDependentState`, and `commitDocument` clears `cleanupNotice` via `onAfterCommit`.

- [ ] **Step 5: Verify type-check and full test suite pass**

Run: `.\node_modules\.bin\tsc.cmd --noEmit; .\node_modules\.bin\vitest.cmd run`
Expected: PASS across all test suites.

---

### Task 6: Extract `StatusBanners.tsx`, lazy-load `HostsCodeEditor`, and final audit check

**Files:**
- Create: `src/components/StatusBanners.tsx`
- Modify: `src/App.tsx`

**Interfaces:**
- Consumes: `@/components/ui/alert`, `@/components/ui/button`, `@/types/hostsApi`, `@/types/editorState`
- Produces:
  - `src/components/StatusBanners.tsx`: `StatusBanners(props: StatusBannersProps)` rendering loading state, fatal load error, `feedbackBanner`, `statusNotice`, validation/raw-syntax/save error alert, and `cleanupNotice` with exact existing `role`, `aria-label`, and copy.

- [ ] **Step 1: Create `src/components/StatusBanners.tsx`**

Extract the 6 alert/status blocks from `src/App.tsx` verbatim, keeping every `role="status"`, `role="alert"`, `aria-label="Dismiss notification"`, and message string intact.

- [ ] **Step 2: Update `src/App.tsx` to use `StatusBanners` and lazy-load `HostsCodeEditor`**

Load `HostsCodeEditor` with `React.lazy(() => import("@/components/HostsCodeEditor").then((m) => ({ default: m.HostsCodeEditor })))` inside `<Suspense fallback={<div className="rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground" role="status">Loading editor...</div>}>`.

- [ ] **Step 3: Run full build and test suite to verify `React.lazy` compatibility**

Run: `.\node_modules\.bin\tsc.cmd --noEmit; .\node_modules\.bin\vite.cmd build; .\node_modules\.bin\vitest.cmd run`
Expected: All tests pass and Vite builds cleanly with a separate chunk for CodeMirror.
*(Fallback rule from spec: if any existing synchronous test in `App.test.tsx` fails solely because it calls `getByRole("textbox")` synchronously on the tick after clicking "Text View" without `findByRole`, revert only the `React.lazy` wrapper to a static import rather than weakening the test, and note it in the final summary.)*

- [ ] **Step 4: Final audit check against `React-Conventions.md`**

Verify:
- `src/App.tsx` is ~250–350 lines with no direct `invoke(` calls.
- Zero `src/types.ts` or `src/entryFilters.ts` or barrel `index.ts` files remain.
- Zero TypeScript errors, zero failing tests, and `vite build` succeeds.

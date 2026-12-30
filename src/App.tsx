import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AppMenubar } from "@/components/AppMenubar";
import { QuickActionBar } from "@/components/QuickActionBar";
import { HostsCodeEditor } from "@/components/HostsCodeEditor";
import { HostsTable, type EditDraft } from "@/components/HostsTable";
import { AddEntryDialog } from "@/components/dialogs/AddEntryDialog";
import { AddFromUrlDialog } from "@/components/dialogs/AddFromUrlDialog";
import { IpPickerDialog } from "@/components/dialogs/IpPickerDialog";
import { RemoveDuplicatesDialog } from "@/components/dialogs/RemoveDuplicatesDialog";
import { ResolveConflictsDialog } from "@/components/dialogs/ResolveConflictsDialog";
import { ImportHostsDialog } from "@/components/dialogs/ImportHostsDialog";
import { AboutDialog } from "@/components/dialogs/AboutDialog";
import { RestoreBackupDialog } from "@/components/dialogs/RestoreBackupDialog";
import {
  UnsavedChangesDialog,
  type PendingUnsavedAction,
} from "@/components/dialogs/UnsavedChangesDialog";
import type { BulkReadyEntry } from "@/BulkUrlPanel";
import { DnsServersDialog } from "@/DnsServersDialog";
import {
  computeFilterCounts,
  cycleSortState,
  filterEntries,
  getEntryIssueFlagsMap,
  mergeImportedDocument,
  sortEntries,
  type QuickFilter,
  type SortColumn,
  type SortState,
} from "@/entryFilters";
import {
  BUILTIN_DNS_PRESETS,
  DEFAULT_DNS_SERVER_ID,
  type AppSettings,
  type BackupContent,
  type BackupEntry,
  type ConflictResolutionChoice,
  type ConflictsPreview,
  type DnsARecord,
  type DnsFlushResult,
  type DnsLookupResult,
  type DnsServer,
  type DuplicatesPreview,
  type EditorView,
  type HostEntry,
  type HostsDocument,
  type ImportHostsPreview,
  type LoadedHosts,
  type LookupMetadata,
  type ParseRawResult,
  type RawSyntaxError,
  type ResolveConflictsResult,
  type RestoredBackup,
  type SavedHosts,
  type ThemePreference,
  type UpsertResult,
  type ValidationError,
} from "@/types";

interface DocumentHistory {
  past: HostsDocument[];
  present: HostsDocument;
  future: HostsDocument[];
}

interface IpPickerState {
  hostname: string;
  serverName: string;
  records: DnsARecord[];
  targetEntryId?: string;
}

interface FeedbackBanner {
  kind: "success" | "error";
  message: string;
}

const PAGE_SIZE = 200;

function getLookupMetaKey(id: string, ip: string, hostname: string): string {
  return `${id}:${ip}:${hostname}`;
}

function isValidationSaveError(
  err: unknown,
): err is { kind: "validation"; errors: ValidationError[] } {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { kind?: unknown }).kind === "validation" &&
    Array.isArray((err as { errors?: unknown }).errors)
  );
}

function extractErrorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  if (
    typeof err === "object" &&
    err !== null &&
    "message" in err &&
    typeof (err as { message?: unknown }).message === "string"
  ) {
    return (err as { message: string }).message;
  }
  return String(err);
}

function getSystemTheme(): "dark" | "light" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function resolveTheme(preference: ThemePreference): "dark" | "light" {
  return preference === "system" ? getSystemTheme() : preference;
}

function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

function documentsEqual(a: HostsDocument, b: HostsDocument): boolean {
  if (a === b) return true;
  const aNodes = a.nodes;
  const bNodes = b.nodes;
  if (aNodes.length !== bNodes.length) return false;
  for (let i = 0; i < aNodes.length; i += 1) {
    const x = aNodes[i];
    const y = bNodes[i];
    if (x === y) continue;
    if (x.kind !== y.kind) return false;
    if (x.kind === "entry" && y.kind === "entry") {
      if (
        x.id !== y.id ||
        x.enabled !== y.enabled ||
        x.ip !== y.ip ||
        x.hostname !== y.hostname ||
        (x.comment ?? null) !== (y.comment ?? null)
      ) {
        return false;
      }
    } else if (x.kind !== "entry" && y.kind !== "entry") {
      if (x.raw !== y.raw) return false;
    }
  }
  return true;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

function App() {
  const [fileMeta, setFileMeta] = useState<{
    path: string;
    isSystemHosts: boolean;
  } | null>(null);
  const [savedDocument, setSavedDocument] = useState<HostsDocument | null>(
    null,
  );
  const [history, setHistory] = useState<DocumentHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [themePreference, setThemePreference] =
    useState<ThemePreference>("system");
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">(() =>
    resolveTheme("system"),
  );
  const [autoFlushDns, setAutoFlushDns] = useState(true);
  const [flushingDns, setFlushingDns] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [statusNotice, setStatusNotice] = useState<FeedbackBanner | null>(null);

  const [isRestoreOpen, setIsRestoreOpen] = useState(false);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [selectedBackupId, setSelectedBackupId] = useState<string | null>(null);
  const [backupPreview, setBackupPreview] = useState<BackupContent | null>(
    null,
  );
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const backupPreviewReqIdRef = useRef(0);

  const [builtinDnsServers, setBuiltinDnsServers] =
    useState<DnsServer[]>(BUILTIN_DNS_PRESETS);
  const [customDnsServers, setCustomDnsServers] = useState<DnsServer[]>([]);
  const [selectedDnsServerId, setSelectedDnsServerId] = useState<string>(
    DEFAULT_DNS_SERVER_ID,
  );
  const [isDnsManagerOpen, setIsDnsManagerOpen] = useState(false);
  const [lookupMetaByEntryId, setLookupMetaByEntryId] = useState<
    Record<string, LookupMetadata>
  >({});
  const [feedbackBanner, setFeedbackBanner] = useState<FeedbackBanner | null>(
    null,
  );

  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addIp, setAddIp] = useState("");
  const [addHostname, setAddHostname] = useState("");
  const [addComment, setAddComment] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [submittingAdd, setSubmittingAdd] = useState(false);

  const [isUrlModalOpen, setIsUrlModalOpen] = useState(false);
  const [urlModalMode, setUrlModalMode] = useState<"single" | "bulk">("single");
  const [urlInput, setUrlInput] = useState("");
  const [urlLookupLoading, setUrlLookupLoading] = useState(false);
  const [bulkApplying, setBulkApplying] = useState(false);
  const [urlLookupError, setUrlLookupError] = useState<string | null>(null);
  const [ipPicker, setIpPicker] = useState<IpPickerState | null>(null);
  const [relookupEntryId, setRelookupEntryId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>(
    [],
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingUnsavedAction, setPendingUnsavedAction] =
    useState<PendingUnsavedAction | null>(null);

  const [duplicatesPreview, setDuplicatesPreview] =
    useState<DuplicatesPreview | null>(null);
  const [loadingDuplicates, setLoadingDuplicates] = useState(false);
  const [conflictsPreview, setConflictsPreview] =
    useState<ConflictsPreview | null>(null);
  const [loadingConflicts, setLoadingConflicts] = useState(false);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);
  const [importPreview, setImportPreview] = useState<ImportHostsPreview | null>(
    null,
  );
  const [isAboutOpen, setIsAboutOpen] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [activeFilter, setActiveFilter] = useState<QuickFilter>("all");
  const [sortState, setSortState] = useState<SortState>(null);
  const [currentPage, setCurrentPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  const [viewMode, setViewMode] = useState<EditorView>("table");
  const [rawText, setRawText] = useState("");
  const [rawBaselineText, setRawBaselineText] = useState("");
  const [rawSyntaxErrors, setRawSyntaxErrors] = useState<RawSyntaxError[]>([]);
  const [syncingView, setSyncingView] = useState(false);

  const hasRawEdits = viewMode === "raw" && rawText !== rawBaselineText;
  const isDocumentDirty = useMemo(
    () =>
      Boolean(
        history &&
          savedDocument &&
          !documentsEqual(history.present, savedDocument),
      ),
    [history, savedDocument],
  );
  const isDirty = isDocumentDirty || hasRawEdits;
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  const applyLoadedHosts = useCallback((loaded: LoadedHosts) => {
    setFileMeta({
      path: loaded.path,
      isSystemHosts: loaded.isSystemHosts,
    });
    setSavedDocument(loaded.document);
    setHistory({
      past: [],
      present: loaded.document,
      future: [],
    });
    setEditDraft(null);
    setSearchQuery("");
    setActiveFilter("all");
    setSortState(null);
    setCurrentPage(0);
    setSelectedIds(new Set());
    setDuplicatesPreview(null);
    setConflictsPreview(null);
    setImportPreview(null);
    setCleanupNotice(null);
    setLookupMetaByEntryId({});
    setFeedbackBanner(null);
    setValidationErrors([]);
    setSaveError(null);
    setError(null);
    setViewMode("table");
    const normalizedRaw = normalizeLineEndings(loaded.rawText);
    setRawText(normalizedRaw);
    setRawBaselineText(normalizedRaw);
    setRawSyntaxErrors([]);
  }, []);

  const loadHostsFile = useCallback(
    async (path?: string) => {
      try {
        const loaded = await invoke<LoadedHosts>(
          "load_hosts",
          path ? { path } : undefined,
        );
        applyLoadedHosts(loaded);
      } catch (err) {
        setError(extractErrorMessage(err));
      }
    },
    [applyLoadedHosts],
  );

  useEffect(() => {
    let active = true;

    async function initialize() {
      const [hostsResult, settingsResult, presetsResult] =
        await Promise.allSettled([
          invoke<LoadedHosts>("load_hosts"),
          invoke<AppSettings>("load_settings"),
          invoke<DnsServer[]>("list_dns_presets"),
        ]);

      if (!active) return;

      const loadedPresets =
        presetsResult.status === "fulfilled" &&
        Array.isArray(presetsResult.value) &&
        presetsResult.value.length > 0
          ? presetsResult.value
          : BUILTIN_DNS_PRESETS;
      setBuiltinDnsServers(loadedPresets);

      if (settingsResult.status === "fulfilled" && settingsResult.value) {
        setThemePreference(settingsResult.value.theme);
        if (typeof settingsResult.value.autoFlushDns === "boolean") {
          setAutoFlushDns(settingsResult.value.autoFlushDns);
        }
        const loadedCustom = Array.isArray(
          settingsResult.value.customDnsServers,
        )
          ? settingsResult.value.customDnsServers
          : [];
        setCustomDnsServers(loadedCustom);

        const requestedId = settingsResult.value.selectedDnsServerId;
        const allServers = [...loadedPresets, ...loadedCustom];
        if (requestedId && allServers.some((s) => s.id === requestedId)) {
          setSelectedDnsServerId(requestedId);
        } else {
          setSelectedDnsServerId(DEFAULT_DNS_SERVER_ID);
        }
      }

      if (hostsResult.status === "fulfilled") {
        applyLoadedHosts(hostsResult.value);
      } else {
        setError(extractErrorMessage(hostsResult.reason));
      }

      setLoading(false);
    }

    initialize();
    return () => {
      active = false;
    };
  }, [applyLoadedHosts]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;

    async function registerCloseGuard() {
      try {
        const fn = await getCurrentWindow().onCloseRequested((event) => {
          if (isDirtyRef.current) {
            event.preventDefault();
            setPendingUnsavedAction("close");
          }
        });
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      } catch {
        // Window API may be unavailable in non-Tauri environments.
      }
    }

    registerCloseGuard();
    return () => {
      disposed = true;
      if (unlisten) {
        try {
          void Promise.resolve(unlisten()).catch(() => {});
        } catch {
          // Ignore teardown errors when the Tauri event bridge is already closed.
        }
      }
    };
  }, []);

  useEffect(() => {
    const apply = () => {
      const next = resolveTheme(themePreference);
      setResolvedTheme(next);
      document.documentElement.dataset.theme = next;
      document.documentElement.classList.toggle("dark", next === "dark");
    };

    apply();

    if (themePreference !== "system") {
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [themePreference]);

  const commitDocument = useCallback((next: HostsDocument) => {
    setValidationErrors([]);
    setSaveError(null);
    setCleanupNotice(null);
    setHistory((prev) => {
      if (!prev || documentsEqual(prev.present, next)) {
        return prev;
      }
      return {
        past: [...prev.past, prev.present],
        present: next,
        future: [],
      };
    });
  }, []);

  const syncRawFromDocument = useCallback(async (doc: HostsDocument) => {
    try {
      const serialized = normalizeLineEndings(
        await invoke<string>("serialize_hosts", {
          document: doc,
        }),
      );
      setRawText(serialized);
      setRawBaselineText(serialized);
      setRawSyntaxErrors([]);
    } catch (err) {
      setSaveError(extractErrorMessage(err));
    }
  }, []);

  const syncRawToDocument =
    useCallback(async (): Promise<HostsDocument | null> => {
      if (!history) return null;
      if (viewMode !== "raw" || rawText === rawBaselineText) {
        return history.present;
      }

      try {
        const parsed = await invoke<ParseRawResult>("parse_raw_hosts", {
          rawText,
        });
        if (parsed.errors.length > 0) {
          setRawSyntaxErrors(parsed.errors);
          return null;
        }
        setRawSyntaxErrors([]);
        setRawBaselineText(rawText);
        commitDocument(parsed.document);
        return parsed.document;
      } catch (err) {
        setSaveError(extractErrorMessage(err));
        return null;
      }
    }, [commitDocument, history, rawBaselineText, rawText, viewMode]);

  const handleSwitchToRaw = useCallback(async () => {
    if (viewMode === "raw" || !history || syncingView) return;
    setEditDraft(null);
    setSaveError(null);
    setSyncingView(true);
    try {
      const serialized = normalizeLineEndings(
        await invoke<string>("serialize_hosts", {
          document: history.present,
        }),
      );
      setRawText(serialized);
      setRawBaselineText(serialized);
      setRawSyntaxErrors([]);
      setViewMode("raw");
    } catch (err) {
      setSaveError(extractErrorMessage(err));
    } finally {
      setSyncingView(false);
    }
  }, [history, syncingView, viewMode]);

  const handleSwitchToTable = useCallback(async () => {
    if (viewMode === "table" || !history || syncingView) return;
    setSyncingView(true);
    try {
      const synced = await syncRawToDocument();
      if (synced) {
        setViewMode("table");
      }
    } finally {
      setSyncingView(false);
    }
  }, [history, syncRawToDocument, syncingView, viewMode]);

  const handleUndo = useCallback(() => {
    if (!history) return;
    if (viewMode === "raw" && hasRawEdits) {
      setRawText(rawBaselineText);
      setRawSyntaxErrors([]);
      setSaveError(null);
      return;
    }
    if (history.past.length === 0) return;
    const previous = history.past[history.past.length - 1];
    setEditDraft(null);
    setCleanupNotice(null);
    setValidationErrors([]);
    setSaveError(null);
    setRawSyntaxErrors([]);
    setHistory({
      past: history.past.slice(0, -1),
      present: previous,
      future: [history.present, ...history.future],
    });
    if (viewMode === "raw") {
      void syncRawFromDocument(previous);
    }
  }, [hasRawEdits, history, rawBaselineText, syncRawFromDocument, viewMode]);

  const handleRedo = useCallback(() => {
    if (!history || history.future.length === 0) return;
    const [next, ...rest] = history.future;
    setEditDraft(null);
    setValidationErrors([]);
    setSaveError(null);
    setRawSyntaxErrors([]);
    setHistory({
      past: [...history.past, history.present],
      present: next,
      future: rest,
    });
    if (viewMode === "raw") {
      void syncRawFromDocument(next);
    }
  }, [history, syncRawFromDocument, viewMode]);

  const performSave = useCallback(
    async (targetPath: string): Promise<boolean> => {
      if (!history || saving) return false;

      setSaving(true);
      setValidationErrors([]);
      setSaveError(null);

      try {
        const docToSave = await syncRawToDocument();
        if (!docToSave) {
          return false;
        }

        const saved = await invoke<SavedHosts>("save_hosts", {
          path: targetPath,
          document: docToSave,
          flushDns: autoFlushDns,
        });
        setFileMeta({
          path: saved.path,
          isSystemHosts: saved.isSystemHosts,
        });
        setSavedDocument(docToSave);
        if (viewMode === "raw") {
          const normalizedSaved = normalizeLineEndings(saved.rawText);
          setRawText(normalizedSaved);
          setRawBaselineText(normalizedSaved);
        }
        if (saved.flushResult) {
          setStatusNotice({
            kind: saved.flushResult.success ? "success" : "error",
            message: saved.flushResult.message,
          });
        }
        return true;
      } catch (err) {
        if (isValidationSaveError(err)) {
          setValidationErrors(err.errors);
        } else {
          setSaveError(extractErrorMessage(err));
        }
        return false;
      } finally {
        setSaving(false);
      }
    },
    [autoFlushDns, history, saving, syncRawToDocument, viewMode],
  );

  const handleSaveClick = useCallback(() => {
    if (!fileMeta) return;
    void performSave(fileMeta.path);
  }, [fileMeta, performSave]);

  const performOpenDialog = useCallback(async () => {
    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: "Open Hosts File",
      });
      if (typeof selected === "string" && selected.length > 0) {
        await loadHostsFile(selected);
      }
    } catch (err) {
      setSaveError(extractErrorMessage(err));
    }
  }, [loadHostsFile]);

  const handleOpenClick = useCallback(() => {
    if (isDirty) {
      setPendingUnsavedAction("open");
      return;
    }
    void performOpenDialog();
  }, [isDirty, performOpenDialog]);

  const handleSaveAsClick = useCallback(async () => {
    if (!history || saving) return;
    try {
      const selected = await save({
        defaultPath: fileMeta?.path,
        title: "Save Hosts File As",
      });
      if (typeof selected === "string" && selected.length > 0) {
        await performSave(selected);
      }
    } catch (err) {
      setSaveError(extractErrorMessage(err));
    }
  }, [fileMeta, history, performSave, saving]);

  const handleExportClick = useCallback(async () => {
    if (!history || saving) return;
    setValidationErrors([]);
    setSaveError(null);

    const docToExport = await syncRawToDocument();
    if (!docToExport) return;

    try {
      const selected = await save({
        defaultPath: "hosts.txt",
        title: "Export Hosts File",
      });
      if (typeof selected !== "string" || selected.length === 0) return;

      const exportedPath = await invoke<string>("export_hosts", {
        path: selected,
        document: docToExport,
      });
      setStatusNotice({
        kind: "success",
        message: `Exported hosts file to ${exportedPath}.`,
      });
    } catch (err) {
      if (isValidationSaveError(err)) {
        setValidationErrors(err.errors);
      } else {
        setSaveError(extractErrorMessage(err));
      }
    }
  }, [history, saving, syncRawToDocument]);

  const handleManualBackupClick = useCallback(async () => {
    if (!fileMeta || backingUp || saving) return;
    setBackingUp(true);
    try {
      const backup = await invoke<BackupEntry>("create_backup", {
        path: fileMeta.path,
      });
      setStatusNotice({
        kind: "success",
        message: `Backup created: ${backup.id}`,
      });
    } catch (err) {
      setStatusNotice({
        kind: "error",
        message: extractErrorMessage(err),
      });
    } finally {
      setBackingUp(false);
    }
  }, [backingUp, fileMeta, saving]);

  const handleImportClick = useCallback(async () => {
    if (!history || saving) return;
    setSaveError(null);

    const synced = await syncRawToDocument();
    if (!synced) return;

    try {
      const selected = await open({
        multiple: false,
        directory: false,
        title: "Import Hosts File",
      });
      if (typeof selected !== "string" || selected.length === 0) return;

      const preview = await invoke<ImportHostsPreview>(
        "read_hosts_for_import",
        { path: selected },
      );
      setImportPreview(preview);
    } catch (err) {
      setStatusNotice({
        kind: "error",
        message: extractErrorMessage(err),
      });
    }
  }, [history, saving, syncRawToDocument]);

  const handleConfirmImportMerge = useCallback(() => {
    if (!history || !importPreview) return;
    setEditDraft(null);
    const merged = mergeImportedDocument(history.present, importPreview.document);
    commitDocument(merged);
    if (viewMode === "raw") {
      void syncRawFromDocument(merged);
    }
    setStatusNotice({
      kind: "success",
      message: `Merged ${importPreview.entryCount} ${importPreview.entryCount === 1 ? "entry" : "entries"} from ${importPreview.path}.`,
    });
    setImportPreview(null);
  }, [commitDocument, history, importPreview, syncRawFromDocument, viewMode]);

  const handleConfirmImportReplace = useCallback(() => {
    if (!history || !importPreview) return;
    setEditDraft(null);
    setSelectedIds(new Set());
    commitDocument(importPreview.document);
    if (viewMode === "raw") {
      void syncRawFromDocument(importPreview.document);
    }
    setStatusNotice({
      kind: "success",
      message: `Replaced editor contents with ${importPreview.entryCount} ${importPreview.entryCount === 1 ? "entry" : "entries"} from ${importPreview.path}.`,
    });
    setImportPreview(null);
  }, [commitDocument, history, importPreview, syncRawFromDocument, viewMode]);

  const loadBackupPreview = useCallback(async (backupId: string) => {
    const reqId = ++backupPreviewReqIdRef.current;
    setSelectedBackupId(backupId);
    setLoadingPreview(true);
    setRestoreError(null);
    try {
      const content = await invoke<BackupContent>("read_backup", { backupId });
      if (backupPreviewReqIdRef.current !== reqId) return;
      setBackupPreview(content);
    } catch (err) {
      if (backupPreviewReqIdRef.current !== reqId) return;
      setBackupPreview(null);
      setRestoreError(extractErrorMessage(err));
    } finally {
      if (backupPreviewReqIdRef.current === reqId) {
        setLoadingPreview(false);
      }
    }
  }, []);

  const performOpenRestore = useCallback(async () => {
    backupPreviewReqIdRef.current += 1;
    setIsRestoreOpen(true);
    setLoadingBackups(true);
    setRestoreError(null);
    setBackupPreview(null);
    setSelectedBackupId(null);
    try {
      const list = await invoke<BackupEntry[]>("list_backups");
      setBackups(list);
      setLoadingBackups(false);
      if (list.length > 0) {
        void loadBackupPreview(list[0].id);
      }
    } catch (err) {
      setBackups([]);
      setRestoreError(extractErrorMessage(err));
      setLoadingBackups(false);
    }
  }, [loadBackupPreview]);

  const handleOpenRestore = useCallback(() => {
    if (isDirty) {
      setPendingUnsavedAction("restore");
      return;
    }
    void performOpenRestore();
  }, [isDirty, performOpenRestore]);

  function handleCloseRestore() {
    if (restoringBackup) return;
    backupPreviewReqIdRef.current += 1;
    setIsRestoreOpen(false);
    setRestoreError(null);
  }

  const handleUnsavedCancel = useCallback(() => {
    setPendingUnsavedAction(null);
  }, []);

  const handleUnsavedDiscard = useCallback(async () => {
    const action = pendingUnsavedAction;
    setPendingUnsavedAction(null);
    if (action === "open") {
      await performOpenDialog();
    } else if (action === "restore") {
      await performOpenRestore();
    } else if (action === "close") {
      try {
        await getCurrentWindow().destroy();
      } catch {
        // Ignore if window API is unavailable.
      }
    }
  }, [pendingUnsavedAction, performOpenDialog, performOpenRestore]);

  const handleUnsavedSave = useCallback(async () => {
    const action = pendingUnsavedAction;
    if (!fileMeta) {
      setPendingUnsavedAction(null);
      return;
    }
    const ok = await performSave(fileMeta.path);
    setPendingUnsavedAction(null);
    if (!ok) return;

    if (action === "open") {
      await performOpenDialog();
    } else if (action === "restore") {
      await performOpenRestore();
    } else if (action === "close") {
      try {
        await getCurrentWindow().destroy();
      } catch {
        // Ignore if window API is unavailable.
      }
    }
  }, [
    fileMeta,
    pendingUnsavedAction,
    performOpenDialog,
    performOpenRestore,
    performSave,
  ]);

  useEffect(() => {
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (
        isAddOpen ||
        isRestoreOpen ||
        isUrlModalOpen ||
        isDnsManagerOpen ||
        ipPicker !== null ||
        pendingUnsavedAction !== null ||
        duplicatesPreview !== null ||
        conflictsPreview !== null ||
        importPreview !== null ||
        isAboutOpen
      ) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === "s" && !e.shiftKey) {
        e.preventDefault();
        handleSaveClick();
        return;
      }
      if (key === "o" && !e.shiftKey) {
        e.preventDefault();
        handleOpenClick();
        return;
      }

      if (isEditableTarget(e.target)) return;
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleSaveClick,
    handleOpenClick,
    isAddOpen,
    isRestoreOpen,
    isUrlModalOpen,
    isDnsManagerOpen,
    ipPicker,
    pendingUnsavedAction,
    duplicatesPreview,
    conflictsPreview,
    importPreview,
    isAboutOpen,
  ]);

  const dnsServers = useMemo(
    () => [...builtinDnsServers, ...customDnsServers],
    [builtinDnsServers, customDnsServers],
  );

  const selectedDnsServer = useMemo(
    () =>
      dnsServers.find((s) => s.id === selectedDnsServerId) ??
      dnsServers[0] ??
      BUILTIN_DNS_PRESETS[0],
    [dnsServers, selectedDnsServerId],
  );

  const dohServers = useMemo(
    () => builtinDnsServers.filter((s) => s.protocol === "doh"),
    [builtinDnsServers],
  );

  const udpServers = useMemo(
    () => builtinDnsServers.filter((s) => s.protocol === "udp_tcp"),
    [builtinDnsServers],
  );

  async function persistSettings(next: AppSettings) {
    try {
      await invoke<AppSettings>("save_settings", { settings: next });
    } catch {
      // Setting still applies in-memory even if persisting settings fails.
    }
  }

  async function handleThemeChange(nextTheme: ThemePreference) {
    setThemePreference(nextTheme);
    await persistSettings({
      theme: nextTheme,
      autoFlushDns,
      selectedDnsServerId,
      customDnsServers,
    });
  }

  async function handleAutoFlushChange(nextAutoFlush: boolean) {
    setAutoFlushDns(nextAutoFlush);
    await persistSettings({
      theme: themePreference,
      autoFlushDns: nextAutoFlush,
      selectedDnsServerId,
      customDnsServers,
    });
  }

  async function handleDnsServerChange(nextServerId: string) {
    setSelectedDnsServerId(nextServerId);
    await persistSettings({
      theme: themePreference,
      autoFlushDns,
      selectedDnsServerId: nextServerId,
      customDnsServers,
    });
  }

  async function handleSaveCustomDnsServers(
    nextCustomServers: DnsServer[],
  ): Promise<string | null> {
    const allNext = [...builtinDnsServers, ...nextCustomServers];
    const nextSelectedId = allNext.some((s) => s.id === selectedDnsServerId)
      ? selectedDnsServerId
      : DEFAULT_DNS_SERVER_ID;

    try {
      const saved = await invoke<AppSettings>("save_settings", {
        settings: {
          theme: themePreference,
          autoFlushDns,
          selectedDnsServerId: nextSelectedId,
          customDnsServers: nextCustomServers,
        },
      });
      setCustomDnsServers(saved?.customDnsServers ?? nextCustomServers);
      setSelectedDnsServerId(saved?.selectedDnsServerId ?? nextSelectedId);
      return null;
    } catch (err) {
      return extractErrorMessage(err);
    }
  }

  async function handleFlushDns() {
    if (flushingDns) return;
    setFlushingDns(true);
    try {
      const result = await invoke<DnsFlushResult>("flush_dns");
      setStatusNotice({
        kind: result.success ? "success" : "error",
        message: result.message,
      });
    } catch (err) {
      setStatusNotice({
        kind: "error",
        message: extractErrorMessage(err),
      });
    } finally {
      setFlushingDns(false);
    }
  }

  async function handleConfirmRestore() {
    if (!selectedBackupId || restoringBackup) return;
    setRestoringBackup(true);
    setRestoreError(null);
    try {
      const restored = await invoke<RestoredBackup>("restore_backup", {
        backupId: selectedBackupId,
      });
      applyLoadedHosts(restored);
      setIsRestoreOpen(false);
      if (restored.flushResult) {
        setStatusNotice({
          kind: restored.flushResult.success ? "success" : "error",
          message: `Backup restored. ${restored.flushResult.message}`,
        });
      } else {
        setStatusNotice({
          kind: "success",
          message: `Backup ${restored.backupId} restored.`,
        });
      }
    } catch (err) {
      setRestoreError(extractErrorMessage(err));
    } finally {
      setRestoringBackup(false);
    }
  }

  async function applyResolvedIp(
    hostname: string,
    record: DnsARecord,
    serverName: string,
  ): Promise<boolean> {
    if (!history) return false;
    try {
      const result = await invoke<UpsertResult>("upsert_host_entry", {
        document: history.present,
        ip: record.ip,
        hostname,
        comment: null,
      });
      commitDocument(result.document);
      setLookupMetaByEntryId((prev) => ({
        ...prev,
        [getLookupMetaKey(
          result.entry.id,
          result.entry.ip,
          result.entry.hostname,
        )]: {
          ttl: record.ttl,
          serverName,
          resolvedAt: new Date().toISOString(),
        },
      }));
      const verb =
        result.action === "added"
          ? "Added"
          : result.action === "reenabled"
            ? "Re-enabled"
            : "Updated";
      setFeedbackBanner({
        kind: "success",
        message: `${verb} ${result.entry.hostname} → ${record.ip} (TTL ${record.ttl}s via ${serverName})`,
      });
      return true;
    } catch (err) {
      setFeedbackBanner({
        kind: "error",
        message: extractErrorMessage(err),
      });
      return false;
    }
  }

  function applyRelookupIp(
    entryId: string,
    record: DnsARecord,
    serverName: string,
  ): boolean {
    if (!history) return false;
    const targetNode = history.present.nodes.find(
      (node): node is HostEntry => node.kind === "entry" && node.id === entryId,
    );
    if (!targetNode) return false;

    const nextNodes = history.present.nodes.map((node) =>
      node.kind === "entry" && node.id === entryId
        ? { ...node, ip: record.ip }
        : node,
    );
    commitDocument({ nodes: nextNodes });
    setLookupMetaByEntryId((prev) => ({
      ...prev,
      [getLookupMetaKey(targetNode.id, record.ip, targetNode.hostname)]: {
        ttl: record.ttl,
        serverName,
        resolvedAt: new Date().toISOString(),
      },
    }));
    setFeedbackBanner({
      kind: "success",
      message: `Updated ${targetNode.hostname} → ${record.ip} (TTL ${record.ttl}s via ${serverName})`,
    });
    return true;
  }

  function handleOpenUrlModal() {
    setEditDraft(null);
    setUrlModalMode("single");
    setUrlInput("");
    setUrlLookupError(null);
    setIsUrlModalOpen(true);
  }

  function handleCloseUrlModal() {
    if (bulkApplying) return;
    setIsUrlModalOpen(false);
    setUrlLookupError(null);
  }

  async function handleApplyBulkEntries(items: BulkReadyEntry[]) {
    if (!history || items.length === 0 || bulkApplying) return;
    setBulkApplying(true);
    try {
      let nextDoc = history.present;
      let added = 0;
      let updated = 0;
      const newMeta: Record<string, LookupMetadata> = {};
      const resolvedAt = new Date().toISOString();

      for (const item of items) {
        const result = await invoke<UpsertResult>("upsert_host_entry", {
          document: nextDoc,
          ip: item.record.ip,
          hostname: item.hostname,
          comment: null,
        });
        nextDoc = result.document;
        if (result.action === "added") {
          added += 1;
        } else {
          updated += 1;
        }
        newMeta[
          getLookupMetaKey(
            result.entry.id,
            result.entry.ip,
            result.entry.hostname,
          )
        ] = {
          ttl: item.record.ttl,
          serverName: item.serverName,
          resolvedAt,
        };
      }

      commitDocument(nextDoc);
      setLookupMetaByEntryId((prev) => ({ ...prev, ...newMeta }));
      setIsUrlModalOpen(false);
      const total = added + updated;
      setFeedbackBanner({
        kind: "success",
        message: `Applied ${total} ${total === 1 ? "entry" : "entries"} (${added} added, ${updated} updated).`,
      });
    } catch (err) {
      const message = extractErrorMessage(err);
      setFeedbackBanner({
        kind: "error",
        message,
      });
      throw new Error(message);
    } finally {
      setBulkApplying(false);
    }
  }

  async function handleUrlLookupSubmit(e: FormEvent) {
    e.preventDefault();
    if (!history || urlLookupLoading) return;

    const trimmed = urlInput.trim();
    if (!trimmed) {
      setUrlLookupError("Enter a URL or domain name.");
      return;
    }

    setUrlLookupLoading(true);
    setUrlLookupError(null);
    try {
      const result = await invoke<DnsLookupResult>("lookup_dns_single", {
        input: trimmed,
        server: selectedDnsServer,
      });

      if (result.error || result.records.length === 0) {
        setUrlLookupError(
          result.error ?? "No IPv4 (A) records found for this hostname.",
        );
        return;
      }

      if (result.records.length === 1) {
        const applied = await applyResolvedIp(
          result.hostname,
          result.records[0],
          result.serverName,
        );
        if (applied) {
          setIsUrlModalOpen(false);
        }
      } else {
        setIsUrlModalOpen(false);
        setIpPicker({
          hostname: result.hostname,
          serverName: result.serverName,
          records: result.records,
        });
      }
    } catch (err) {
      setUrlLookupError(extractErrorMessage(err));
    } finally {
      setUrlLookupLoading(false);
    }
  }

  async function handlePickIp(record: DnsARecord) {
    if (!ipPicker) return;
    const { hostname, serverName, targetEntryId } = ipPicker;
    setIpPicker(null);
    if (targetEntryId) {
      applyRelookupIp(targetEntryId, record, serverName);
    } else {
      await applyResolvedIp(hostname, record, serverName);
    }
  }

  async function handleRelookupRow(entry: HostEntry) {
    if (!history || relookupEntryId !== null) return;
    setRelookupEntryId(entry.id);
    setFeedbackBanner(null);
    try {
      const result = await invoke<DnsLookupResult>("lookup_dns_single", {
        input: entry.hostname,
        server: selectedDnsServer,
      });

      if (result.error || result.records.length === 0) {
        setFeedbackBanner({
          kind: "error",
          message: `Re-lookup failed for ${entry.hostname}: ${result.error ?? "No IPv4 (A) records found."}`,
        });
        return;
      }

      if (result.records.length === 1) {
        applyRelookupIp(entry.id, result.records[0], result.serverName);
      } else {
        setIpPicker({
          hostname: result.hostname,
          serverName: result.serverName,
          records: result.records,
          targetEntryId: entry.id,
        });
      }
    } catch (err) {
      setFeedbackBanner({
        kind: "error",
        message: `Re-lookup failed for ${entry.hostname}: ${extractErrorMessage(err)}`,
      });
    } finally {
      setRelookupEntryId(null);
    }
  }

  function handleOpenAdd() {
    setEditDraft(null);
    setAddIp("");
    setAddHostname("");
    setAddComment("");
    setAddError(null);
    setIsAddOpen(true);
  }

  function handleCloseAdd() {
    setIsAddOpen(false);
    setAddError(null);
  }

  async function handleRemoveDuplicatesClick() {
    if (!history || loadingDuplicates) return;
    setEditDraft(null);
    setCleanupNotice(null);
    setLoadingDuplicates(true);
    try {
      const preview = await invoke<DuplicatesPreview>("preview_duplicates", {
        document: history.present,
      });
      if (preview.totalRemoved === 0) {
        setCleanupNotice("No exact duplicates found.");
      } else {
        setDuplicatesPreview(preview);
      }
    } catch (err) {
      setSaveError(extractErrorMessage(err));
    } finally {
      setLoadingDuplicates(false);
    }
  }

  function handleConfirmDuplicates() {
    if (!duplicatesPreview) return;
    commitDocument(duplicatesPreview.document);
    setDuplicatesPreview(null);
  }

  async function handleResolveConflictsClick() {
    if (!history || loadingConflicts) return;
    setEditDraft(null);
    setCleanupNotice(null);
    setLoadingConflicts(true);
    try {
      const preview = await invoke<ConflictsPreview>("preview_conflicts", {
        document: history.present,
      });
      if (preview.groups.length === 0) {
        setCleanupNotice("No IP conflicts found.");
      } else {
        setConflictsPreview(preview);
      }
    } catch (err) {
      setSaveError(extractErrorMessage(err));
    } finally {
      setLoadingConflicts(false);
    }
  }

  async function handleConfirmResolveConflicts(
    choices: ConflictResolutionChoice[],
  ) {
    if (!history) return;
    try {
      const result = await invoke<ResolveConflictsResult>("resolve_conflicts", {
        document: history.present,
        choices,
      });
      commitDocument(result.document);
      setConflictsPreview(null);
      setStatusNotice({
        kind: "success",
        message: `Resolved conflicts (removed ${result.removedCount} ${result.removedCount === 1 ? "entry" : "entries"}).`,
      });
    } catch (err) {
      setSaveError(extractErrorMessage(err));
    }
  }

  async function handleAddSubmit(e: FormEvent) {
    e.preventDefault();
    if (!history || submittingAdd) return;

    const trimmedIp = addIp.trim();
    const trimmedHostname = addHostname.trim();
    if (!trimmedIp || !trimmedHostname) {
      setAddError("IP address and hostname are required.");
      return;
    }

    setSubmittingAdd(true);
    setAddError(null);
    try {
      const result = await invoke<UpsertResult>("upsert_host_entry", {
        document: history.present,
        ip: trimmedIp,
        hostname: trimmedHostname,
        comment: addComment.trim() || null,
      });
      commitDocument(result.document);
      setIsAddOpen(false);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmittingAdd(false);
    }
  }

  function handleToggleEntry(id: string) {
    if (!history) return;
    const nextNodes = history.present.nodes.map((node) =>
      node.kind === "entry" && node.id === id
        ? { ...node, enabled: !node.enabled }
        : node,
    );
    commitDocument({ nodes: nextNodes });
  }

  function handleDeleteEntry(id: string) {
    if (!history) return;
    if (editDraft?.id === id) {
      setEditDraft(null);
    }
    const nextNodes = history.present.nodes.filter(
      (node) => !(node.kind === "entry" && node.id === id),
    );
    commitDocument({ nodes: nextNodes });
  }

  function handleStartEdit(entry: HostEntry) {
    setEditDraft({
      id: entry.id,
      ip: entry.ip,
      hostname: entry.hostname,
      comment: entry.comment ?? "",
    });
  }

  function handleSaveEdit() {
    if (!history || !editDraft) return;
    const ip = editDraft.ip.trim();
    const hostname = editDraft.hostname.trim();
    if (!ip || !hostname) return;

    const comment = editDraft.comment.trim() || null;
    const nextNodes = history.present.nodes.map((node) =>
      node.kind === "entry" && node.id === editDraft.id
        ? { ...node, ip, hostname, comment }
        : node,
    );
    commitDocument({ nodes: nextNodes });
    setEditDraft(null);
  }

  const entries: HostEntry[] = useMemo(
    () =>
      history
        ? history.present.nodes.filter(
            (node): node is HostEntry => node.kind === "entry",
          )
        : [],
    [history],
  );

  const issueFlagsByEntryId = useMemo(
    () => getEntryIssueFlagsMap(entries),
    [entries],
  );

  const filterCounts = useMemo(
    () => computeFilterCounts(entries, issueFlagsByEntryId),
    [entries, issueFlagsByEntryId],
  );

  const visibleEntries = useMemo(() => {
    const filtered = filterEntries(
      entries,
      activeFilter,
      deferredSearchQuery,
      issueFlagsByEntryId,
    );
    return sortEntries(filtered, sortState);
  }, [entries, activeFilter, deferredSearchQuery, issueFlagsByEntryId, sortState]);

  function handleSortChange(column: SortColumn) {
    setSortState((prev) => cycleSortState(prev, column));
    setCurrentPage(0);
  }

  const totalPages = Math.max(1, Math.ceil(visibleEntries.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages - 1);
  const pagedEntries = useMemo(() => {
    if (visibleEntries.length <= PAGE_SIZE) return visibleEntries;
    const start = safePage * PAGE_SIZE;
    return visibleEntries.slice(start, start + PAGE_SIZE);
  }, [visibleEntries, safePage]);

  const activeSelectedIds = useMemo(() => {
    if (selectedIds.size === 0) return selectedIds;
    const validIds = new Set(entries.map((e) => e.id));
    const next = new Set<string>();
    for (const id of selectedIds) {
      if (validIds.has(id)) next.add(id);
    }
    return next;
  }, [entries, selectedIds]);

  const allVisibleSelected =
    visibleEntries.length > 0 &&
    visibleEntries.every((entry) => activeSelectedIds.has(entry.id));

  const someVisibleSelected =
    !allVisibleSelected &&
    visibleEntries.some((entry) => activeSelectedIds.has(entry.id));

  function handleToggleRowSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function handleToggleSelectAllVisible() {
    if (visibleEntries.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const entry of visibleEntries) {
          next.delete(entry.id);
        }
      } else {
        for (const entry of visibleEntries) {
          next.add(entry.id);
        }
      }
      return next;
    });
  }

  function handleBulkSetEnabled(enabled: boolean) {
    if (!history || activeSelectedIds.size === 0) return;
    const nextNodes = history.present.nodes.map((node) =>
      node.kind === "entry" && activeSelectedIds.has(node.id)
        ? { ...node, enabled }
        : node,
    );
    commitDocument({ nodes: nextNodes });
    setSelectedIds(new Set());
  }

  function handleBulkDelete() {
    if (!history || activeSelectedIds.size === 0) return;
    if (editDraft && activeSelectedIds.has(editDraft.id)) {
      setEditDraft(null);
    }
    const nextNodes = history.present.nodes.filter(
      (node) => !(node.kind === "entry" && activeSelectedIds.has(node.id)),
    );
    commitDocument({ nodes: nextNodes });
    setSelectedIds(new Set());
  }

  const errorsByEntryId = useMemo(() => {
    const map = new Map<string, ValidationError[]>();
    for (const err of validationErrors) {
      const list = map.get(err.entryId) ?? [];
      list.push(err);
      map.set(err.entryId, list);
    }
    return map;
  }, [validationErrors]);

  const canUndo = Boolean(history && (history.past.length > 0 || hasRawEdits));
  const canRedo = Boolean(history && history.future.length > 0);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 bg-background">
        <AppMenubar
          fileMeta={fileMeta}
          entryCount={entries.length}
          isDirty={isDirty}
          hasDocument={Boolean(history)}
          loading={loading}
          saving={saving}
          flushingDns={flushingDns}
          loadingDuplicates={loadingDuplicates}
          loadingConflicts={loadingConflicts}
          backingUp={backingUp}
          syncingView={syncingView}
          canUndo={canUndo}
          canRedo={canRedo}
          viewMode={viewMode}
          autoFlushDns={autoFlushDns}
          themePreference={themePreference}
          onOpen={handleOpenClick}
          onSave={handleSaveClick}
          onSaveAs={() => void handleSaveAsClick()}
          onImport={() => void handleImportClick()}
          onExport={() => void handleExportClick()}
          onBackupNow={() => void handleManualBackupClick()}
          onOpenRestore={handleOpenRestore}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onOpenAdd={handleOpenAdd}
          onOpenUrlModal={handleOpenUrlModal}
          onRemoveDuplicates={() => void handleRemoveDuplicatesClick()}
          onResolveConflicts={() => void handleResolveConflictsClick()}
          onFlushDns={() => void handleFlushDns()}
          onAutoFlushChange={(next) => void handleAutoFlushChange(next)}
          onOpenDnsManager={() => setIsDnsManagerOpen(true)}
          onSwitchToTable={() => void handleSwitchToTable()}
          onSwitchToRaw={() => void handleSwitchToRaw()}
          onThemeChange={(t) => void handleThemeChange(t)}
          onOpenAbout={() => setIsAboutOpen(true)}
        />
        <QuickActionBar
          hasDocument={Boolean(history && fileMeta)}
          isDirty={isDirty}
          saving={saving}
          backingUp={backingUp}
          flushingDns={flushingDns}
          syncingView={syncingView}
          canUndo={canUndo}
          canRedo={canRedo}
          viewMode={viewMode}
          onSave={handleSaveClick}
          onBackupNow={() => void handleManualBackupClick()}
          onImport={() => void handleImportClick()}
          onExport={() => void handleExportClick()}
          onOpenAdd={handleOpenAdd}
          onOpenUrlModal={handleOpenUrlModal}
          onFlushDns={() => void handleFlushDns()}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onSwitchToTable={() => void handleSwitchToTable()}
          onSwitchToRaw={() => void handleSwitchToRaw()}
        />
      </header>

      <main className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-3 p-4">
        {loading && (
          <div
            className="rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground"
            role="status"
          >
            Loading hosts file...
          </div>
        )}

        {!loading && error && (
          <Alert variant="destructive" role="alert">
            <div>
              <AlertTitle>Unable to load hosts file</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </div>
          </Alert>
        )}

        {!loading && !error && feedbackBanner && (
          <Alert
            variant={
              feedbackBanner.kind === "error" ? "destructive" : "success"
            }
            role={feedbackBanner.kind === "error" ? "alert" : "status"}
          >
            <AlertDescription>{feedbackBanner.message}</AlertDescription>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setFeedbackBanner(null)}
            >
              Dismiss
            </Button>
          </Alert>
        )}

        {!loading && !error && statusNotice && (
          <Alert
            variant={statusNotice.kind === "error" ? "destructive" : "success"}
            role={statusNotice.kind === "error" ? "alert" : "status"}
          >
            <AlertDescription>{statusNotice.message}</AlertDescription>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label="Dismiss notification"
              onClick={() => setStatusNotice(null)}
            >
              Dismiss
            </Button>
          </Alert>
        )}

        {!loading &&
          !error &&
          (validationErrors.length > 0 ||
            rawSyntaxErrors.length > 0 ||
            saveError) && (
            <Alert variant="destructive" role="alert">
              <div className="space-y-1">
                {rawSyntaxErrors.length > 0 ? (
                  <>
                    <AlertTitle>
                      Raw text syntax error: fix {rawSyntaxErrors.length}{" "}
                      malformed{" "}
                      {rawSyntaxErrors.length === 1 ? "line" : "lines"}
                    </AlertTitle>
                    <AlertDescription>
                      <ul className="list-disc pl-4 text-xs">
                        {rawSyntaxErrors.map((err, index) => (
                          <li key={`raw-${err.line}-${index}`}>
                            Line {err.line}: {err.message}
                          </li>
                        ))}
                      </ul>
                    </AlertDescription>
                  </>
                ) : validationErrors.length > 0 ? (
                  <>
                    <AlertTitle>
                      Save blocked: fix {validationErrors.length} validation{" "}
                      {validationErrors.length === 1 ? "error" : "errors"}
                    </AlertTitle>
                    <AlertDescription>
                      <ul className="list-disc pl-4 text-xs">
                        {validationErrors.map((err, index) => (
                          <li key={`${err.entryId}-${err.field}-${index}`}>
                            {err.message}
                          </li>
                        ))}
                      </ul>
                    </AlertDescription>
                  </>
                ) : (
                  <>
                    <AlertTitle>Unable to save hosts file</AlertTitle>
                    <AlertDescription>{saveError}</AlertDescription>
                  </>
                )}
              </div>
            </Alert>
          )}

        {!loading && !error && cleanupNotice && (
          <Alert variant="default" role="status">
            <AlertDescription>{cleanupNotice}</AlertDescription>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCleanupNotice(null)}
            >
              Dismiss
            </Button>
          </Alert>
        )}

        {!loading && !error && history && viewMode === "raw" && (
          <HostsCodeEditor
            value={rawText}
            onChange={(nextValue) => {
              setRawText(nextValue);
              if (rawSyntaxErrors.length > 0) setRawSyntaxErrors([]);
              if (saveError) setSaveError(null);
            }}
            resolvedTheme={resolvedTheme}
            syntaxErrors={rawSyntaxErrors}
          />
        )}

        {!loading && !error && history && viewMode === "table" && (
          <HostsTable
            entries={entries}
            visibleEntries={visibleEntries}
            pagedEntries={pagedEntries}
            pageSize={PAGE_SIZE}
            safePage={safePage}
            totalPages={totalPages}
            searchQuery={searchQuery}
            activeFilter={activeFilter}
            sortState={sortState}
            filterCounts={filterCounts}
            issueFlagsByEntryId={issueFlagsByEntryId}
            activeSelectedIds={activeSelectedIds}
            allVisibleSelected={allVisibleSelected}
            someVisibleSelected={someVisibleSelected}
            editDraft={editDraft}
            errorsByEntryId={errorsByEntryId}
            lookupMetaByEntryId={lookupMetaByEntryId}
            selectedDnsServerName={selectedDnsServer.name}
            relookupEntryId={relookupEntryId}
            onSearchChange={(q) => {
              setSearchQuery(q);
              setCurrentPage(0);
            }}
            onFilterChange={(f) => {
              setActiveFilter(f);
              setCurrentPage(0);
            }}
            onSortChange={handleSortChange}
            onPageChange={setCurrentPage}
            onToggleSelectAllVisible={handleToggleSelectAllVisible}
            onToggleRowSelect={handleToggleRowSelect}
            onClearSelection={() => setSelectedIds(new Set())}
            onBulkSetEnabled={handleBulkSetEnabled}
            onBulkDelete={handleBulkDelete}
            onToggleEntry={handleToggleEntry}
            onStartEdit={handleStartEdit}
            onEditDraftChange={setEditDraft}
            onSaveEdit={handleSaveEdit}
            onCancelEdit={() => setEditDraft(null)}
            onDeleteEntry={handleDeleteEntry}
            onRelookupRow={(entry) => void handleRelookupRow(entry)}
          />
        )}
      </main>

      {isAddOpen && (
        <AddEntryDialog
          ip={addIp}
          hostname={addHostname}
          comment={addComment}
          error={addError}
          submitting={submittingAdd}
          onIpChange={setAddIp}
          onHostnameChange={setAddHostname}
          onCommentChange={setAddComment}
          onSubmit={handleAddSubmit}
          onClose={handleCloseAdd}
        />
      )}

      {duplicatesPreview !== null && (
        <RemoveDuplicatesDialog
          preview={duplicatesPreview}
          onConfirm={handleConfirmDuplicates}
          onClose={() => setDuplicatesPreview(null)}
        />
      )}

      {conflictsPreview !== null && (
        <ResolveConflictsDialog
          preview={conflictsPreview}
          onResolve={(choices) => void handleConfirmResolveConflicts(choices)}
          onClose={() => setConflictsPreview(null)}
        />
      )}

      {importPreview !== null && (
        <ImportHostsDialog
          preview={importPreview}
          onMerge={handleConfirmImportMerge}
          onReplace={handleConfirmImportReplace}
          onClose={() => setImportPreview(null)}
        />
      )}

      {isRestoreOpen && (
        <RestoreBackupDialog
          backups={backups}
          loadingBackups={loadingBackups}
          selectedBackupId={selectedBackupId}
          backupPreview={backupPreview}
          loadingPreview={loadingPreview}
          restoringBackup={restoringBackup}
          restoreError={restoreError}
          onSelectBackup={(id) => void loadBackupPreview(id)}
          onConfirmRestore={() => void handleConfirmRestore()}
          onClose={handleCloseRestore}
        />
      )}

      {isUrlModalOpen && (
        <AddFromUrlDialog
          mode={urlModalMode}
          urlInput={urlInput}
          lookupLoading={urlLookupLoading}
          bulkApplying={bulkApplying}
          lookupError={urlLookupError}
          selectedDnsServer={selectedDnsServer}
          dohServers={dohServers}
          udpServers={udpServers}
          customDnsServers={customDnsServers}
          onModeChange={setUrlModalMode}
          onUrlInputChange={setUrlInput}
          onDnsServerChange={(id) => void handleDnsServerChange(id)}
          onOpenDnsManager={() => setIsDnsManagerOpen(true)}
          onSingleSubmit={handleUrlLookupSubmit}
          onApplyBulkEntries={handleApplyBulkEntries}
          onClose={handleCloseUrlModal}
        />
      )}

      {ipPicker && (
        <IpPickerDialog
          hostname={ipPicker.hostname}
          serverName={ipPicker.serverName}
          records={ipPicker.records}
          onPickIp={(record) => void handlePickIp(record)}
          onClose={() => setIpPicker(null)}
        />
      )}

      {isDnsManagerOpen && (
        <DnsServersDialog
          builtinServers={builtinDnsServers}
          customServers={customDnsServers}
          selectedServerId={selectedDnsServer.id}
          onSelectServer={(id) => void handleDnsServerChange(id)}
          onSaveCustomServers={handleSaveCustomDnsServers}
          onClose={() => setIsDnsManagerOpen(false)}
        />
      )}

      {isAboutOpen && <AboutDialog onClose={() => setIsAboutOpen(false)} />}

      {pendingUnsavedAction !== null && (
        <UnsavedChangesDialog
          action={pendingUnsavedAction}
          saving={saving}
          onCancel={handleUnsavedCancel}
          onDiscard={() => void handleUnsavedDiscard()}
          onSave={() => void handleUnsavedSave()}
        />
      )}
    </div>
  );
}

export default App;

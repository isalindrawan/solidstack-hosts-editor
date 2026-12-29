import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import {
  BUILTIN_DNS_PRESETS,
  DEFAULT_DNS_SERVER_ID,
  type AppSettings,
  type BackupContent,
  type BackupEntry,
  type DedupPreview,
  type DedupRemovalReason,
  type DnsARecord,
  type DnsFlushResult,
  type DnsLookupResult,
  type DnsServer,
  type EditorView,
  type HostEntry,
  type HostsDocument,
  type LoadedHosts,
  type LookupMetadata,
  type ParseRawResult,
  type RawSyntaxError,
  type RestoredBackup,
  type SavedHosts,
  type ThemePreference,
  type UpsertResult,
  type ValidationError,
} from "./types";
import {
  computeFilterCounts,
  filterEntries,
  getDuplicateStatusMap,
  normalizeHostname,
  type QuickFilter,
} from "./entryFilters";
import { BulkUrlPanel, type BulkReadyEntry } from "./BulkUrlPanel";
import { DnsServersDialog } from "./DnsServersDialog";
import "./App.css";

interface DocumentHistory {
  past: HostsDocument[];
  present: HostsDocument;
  future: HostsDocument[];
}

interface EditDraft {
  id: string;
  ip: string;
  hostname: string;
  comment: string;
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

type PendingUnsavedAction = "open" | "close" | "restore";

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

const PAGE_SIZE = 200;
const DEDUP_PAGE_SIZE = 50;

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

function formatDedupReason(reason: DedupRemovalReason): string {
  switch (reason) {
    case "exact_duplicate":
      return "Exact duplicate";
    case "superseded_ip":
      return "Superseded IP";
    case "disabled_shadow":
      return "Disabled shadow";
  }
}

function App() {
  const [fileMeta, setFileMeta] = useState<{
    path: string;
    isSystemHosts: boolean;
  } | null>(null);
  const [savedDocument, setSavedDocument] = useState<HostsDocument | null>(null);
  const [history, setHistory] = useState<DocumentHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [themePreference, setThemePreference] =
    useState<ThemePreference>("system");
  const [autoFlushDns, setAutoFlushDns] = useState(true);
  const [flushingDns, setFlushingDns] = useState(false);
  const [statusNotice, setStatusNotice] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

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
  const [dedupPreview, setDedupPreview] = useState<DedupPreview | null>(null);
  const [dedupPage, setDedupPage] = useState(0);
  const [dedupNotice, setDedupNotice] = useState<string | null>(null);
  const [loadingDedup, setLoadingDedup] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [activeFilter, setActiveFilter] = useState<QuickFilter>("all");
  const [currentPage, setCurrentPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const selectAllRef = useRef<HTMLInputElement>(null);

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
    setCurrentPage(0);
    setSelectedIds(new Set());
    setDedupPreview(null);
    setDedupNotice(null);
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
      document.documentElement.dataset.theme = resolveTheme(themePreference);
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
    setDedupNotice(null);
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

  const syncRawToDocument = useCallback(async (): Promise<HostsDocument | null> => {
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
    setDedupNotice(null);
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
        dedupPreview !== null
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
    isAddOpen,
    isRestoreOpen,
    isUrlModalOpen,
    isDnsManagerOpen,
    ipPicker,
    pendingUnsavedAction,
    dedupPreview,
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
    if (!history || loadingDedup) return;
    setEditDraft(null);
    setDedupNotice(null);
    setLoadingDedup(true);
    try {
      const preview = await invoke<DedupPreview>("preview_deduplication", {
        document: history.present,
      });
      if (preview.totalRemoved === 0) {
        setDedupNotice("No duplicates or conflicts found.");
      } else {
        setDedupPage(0);
        setDedupPreview(preview);
      }
    } catch (err) {
      setSaveError(extractErrorMessage(err));
    } finally {
      setLoadingDedup(false);
    }
  }

  function handleConfirmDedup() {
    if (!dedupPreview) return;
    commitDocument(dedupPreview.document);
    setDedupPreview(null);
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

  function handleEditKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSaveEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      setEditDraft(null);
    }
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

  const duplicateStatusMap = useMemo(
    () => getDuplicateStatusMap(entries),
    [entries],
  );

  const filterCounts = useMemo(
    () => computeFilterCounts(entries, duplicateStatusMap),
    [entries, duplicateStatusMap],
  );

  const visibleEntries = useMemo(
    () =>
      filterEntries(entries, activeFilter, deferredSearchQuery, duplicateStatusMap),
    [entries, activeFilter, deferredSearchQuery, duplicateStatusMap],
  );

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

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someVisibleSelected;
    }
  }, [someVisibleSelected]);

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
    <div className="app-shell">
      <header className="app-header">
        <div className="header-title-group">
          <h1 className="app-title">Windows Hosts Editor</h1>
          {fileMeta && (
            <div className="file-meta">
              <span className="file-path" title={fileMeta.path}>
                {fileMeta.path}
              </span>
              {fileMeta.isSystemHosts && (
                <span className="badge badge-system">System</span>
              )}
              {isDirty && (
                <span className="badge badge-unsaved" role="status">
                  Unsaved changes
                </span>
              )}
              <span className="entry-count">
                {entries.length} {entries.length === 1 ? "entry" : "entries"}
              </span>
            </div>
          )}
        </div>

        <div className="header-controls">
          <div className="toolbar-actions">
            <button
              type="button"
              className="btn"
              onClick={handleOpenClick}
              disabled={loading || saving}
            >
              Open
            </button>
            {history && fileMeta && (
              <>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleSaveClick}
                  disabled={saving}
                  title="Save (Ctrl+S)"
                >
                  Save
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void handleSaveAsClick()}
                  disabled={saving}
                >
                  Save As
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void handleOpenRestore()}
                  disabled={saving}
                >
                  Restore Backup
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void handleFlushDns()}
                  disabled={flushingDns}
                >
                  Flush DNS
                </button>
                <span className="toolbar-divider" aria-hidden="true" />
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleOpenAdd}
                  disabled={viewMode === "raw"}
                >
                  Add Entry
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={handleOpenUrlModal}
                  disabled={viewMode === "raw"}
                >
                  Add from URL
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setIsDnsManagerOpen(true)}
                  title="Manage custom DNS servers"
                >
                  DNS Servers
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => void handleRemoveDuplicatesClick()}
                  disabled={loadingDedup || saving || viewMode === "raw"}
                >
                  Remove Duplicates
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  title="Undo (Ctrl+Z)"
                >
                  Undo
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  title="Redo (Ctrl+Y)"
                >
                  Redo
                </button>
              </>
            )}
          </div>

          <label className="auto-flush-control">
            <input
              type="checkbox"
              checked={autoFlushDns}
              onChange={(e) => void handleAutoFlushChange(e.target.checked)}
            />
            <span>Auto-flush DNS on Save</span>
          </label>

          <label className="theme-control" htmlFor="theme-select">
            <span>Theme</span>
            <select
              id="theme-select"
              aria-label="Theme"
              value={themePreference}
              onChange={(e) =>
                handleThemeChange(e.target.value as ThemePreference)
              }
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
        </div>
      </header>

      <main className="app-main">
        {loading && (
          <div className="status-panel" role="status">
            Loading hosts file...
          </div>
        )}

        {!loading && error && (
          <div className="status-panel status-error" role="alert">
            <strong>Unable to load hosts file</strong>
            <p>{error}</p>
          </div>
        )}

        {!loading && !error && history && (
          <div className="view-bar">
            <div
              className="view-toggle"
              role="group"
              aria-label="Editor view"
            >
              <button
                type="button"
                className={
                  viewMode === "table"
                    ? "view-toggle-btn active"
                    : "view-toggle-btn"
                }
                aria-pressed={viewMode === "table"}
                onClick={() => void handleSwitchToTable()}
                disabled={syncingView || saving}
              >
                Table View
              </button>
              <button
                type="button"
                className={
                  viewMode === "raw"
                    ? "view-toggle-btn active"
                    : "view-toggle-btn"
                }
                aria-pressed={viewMode === "raw"}
                onClick={() => void handleSwitchToRaw()}
                disabled={syncingView || saving}
              >
                Raw Text View
              </button>
            </div>
          </div>
        )}

        {!loading && !error && feedbackBanner && (
          <div
            className={`feedback-banner ${feedbackBanner.kind === "error" ? "feedback-error" : "feedback-success"}`}
            role={feedbackBanner.kind === "error" ? "alert" : "status"}
          >
            <span>{feedbackBanner.message}</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setFeedbackBanner(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {!loading && !error && statusNotice && (
          <div
            className={
              statusNotice.kind === "success"
                ? "notice-banner notice-success"
                : "notice-banner notice-error"
            }
            role={statusNotice.kind === "error" ? "alert" : "status"}
          >
            <span>{statusNotice.message}</span>
            <button
              type="button"
              className="btn btn-sm"
              aria-label="Dismiss notification"
              onClick={() => setStatusNotice(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {!loading &&
          !error &&
          (validationErrors.length > 0 ||
            rawSyntaxErrors.length > 0 ||
            saveError) && (
            <div className="validation-banner" role="alert">
              {rawSyntaxErrors.length > 0 ? (
                <>
                  <strong>
                    Raw text syntax error: fix {rawSyntaxErrors.length} malformed{" "}
                    {rawSyntaxErrors.length === 1 ? "line" : "lines"}
                  </strong>
                  <ul className="validation-banner-list">
                    {rawSyntaxErrors.map((err, index) => (
                      <li key={`raw-${err.line}-${index}`}>
                        Line {err.line}: {err.message}
                      </li>
                    ))}
                  </ul>
                </>
              ) : validationErrors.length > 0 ? (
                <>
                  <strong>
                    Save blocked: fix {validationErrors.length} validation{" "}
                    {validationErrors.length === 1 ? "error" : "errors"}
                  </strong>
                  <ul className="validation-banner-list">
                    {validationErrors.map((err, index) => (
                      <li key={`${err.entryId}-${err.field}-${index}`}>
                        {err.message}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  <strong>Unable to save hosts file</strong>
                  <p>{saveError}</p>
                </>
              )}
            </div>
          )}

        {!loading && !error && dedupNotice && (
          <div className="info-banner" role="status">
            <span>{dedupNotice}</span>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setDedupNotice(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {!loading && !error && viewMode === "raw" && (
          <div className="raw-editor-container">
            <textarea
              className="raw-editor-textarea mono"
              aria-label="Raw hosts file content"
              value={rawText}
              onChange={(e) => {
                setRawText(e.target.value);
                if (rawSyntaxErrors.length > 0) setRawSyntaxErrors([]);
                if (saveError) setSaveError(null);
              }}
              spellCheck={false}
            />
          </div>
        )}

        {!loading && !error && viewMode === "table" && entries.length === 0 && (
          <div className="status-panel">
            No host entries found in this hosts file.
          </div>
        )}

        {!loading && !error && viewMode === "table" && entries.length > 0 && (
          <>
            <div className="table-controls">
              <input
                type="search"
                className="search-input"
                aria-label="Search entries"
                placeholder="Search IP, hostname, or comment..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(0);
                }}
              />
              <div
                className="filter-chips"
                role="group"
                aria-label="Quick filters"
              >
                {(
                  [
                    { id: "all", label: "All", count: filterCounts.all },
                    {
                      id: "active",
                      label: "Active",
                      count: filterCounts.active,
                    },
                    {
                      id: "disabled",
                      label: "Disabled",
                      count: filterCounts.disabled,
                    },
                    {
                      id: "duplicates",
                      label: "Duplicates & Conflicts",
                      count: filterCounts.duplicates,
                    },
                  ] as const
                ).map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    className={
                      activeFilter === chip.id
                        ? "filter-chip filter-chip-active"
                        : "filter-chip"
                    }
                    aria-pressed={activeFilter === chip.id}
                    onClick={() => {
                      setActiveFilter(chip.id);
                      setCurrentPage(0);
                    }}
                  >
                    {`${chip.label} (${chip.count})`}
                  </button>
                ))}
              </div>
            </div>

            {activeSelectedIds.size > 0 && (
              <div
                className="bulk-action-bar"
                role="region"
                aria-label="Bulk actions"
              >
                <span className="bulk-action-count">
                  {activeSelectedIds.size} selected
                </span>
                <div className="bulk-action-buttons">
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleBulkSetEnabled(true)}
                  >
                    Enable
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => handleBulkSetEnabled(false)}
                  >
                    Disable
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={handleBulkDelete}
                  >
                    Delete
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSelectedIds(new Set())}
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}

            {visibleEntries.length === 0 ? (
              <div className="status-panel">
                No host entries match the current search or filter.
              </div>
            ) : (
              <div className="table-container">
                <table className="hosts-table">
                  <thead>
                    <tr>
                      <th scope="col" className="col-select">
                        <input
                          ref={selectAllRef}
                          type="checkbox"
                          aria-label="Select all visible entries"
                          checked={allVisibleSelected}
                          onChange={handleToggleSelectAllVisible}
                        />
                      </th>
                      <th scope="col" className="col-status">
                        Status
                      </th>
                      <th scope="col" className="col-ip">
                        IP Address
                      </th>
                      <th scope="col" className="col-hostname">
                        Hostname
                      </th>
                      <th scope="col" className="col-comment">
                        Comment
                      </th>
                      <th scope="col" className="col-actions">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pagedEntries.map((entry) => {
                      const isEditing = editDraft?.id === entry.id;
                      const isSelected = activeSelectedIds.has(entry.id);
                      const duplicateStatus = duplicateStatusMap.get(
                        normalizeHostname(entry.hostname),
                      );
                      const rowErrors = errorsByEntryId.get(entry.id) ?? [];
                      const ipError = rowErrors.find((e) => e.field === "ip");
                      const hostnameError = rowErrors.find(
                        (e) => e.field === "hostname",
                      );
                      const commentError = rowErrors.find(
                        (e) => e.field === "comment",
                      );
                      const lookupMeta =
                        lookupMetaByEntryId[
                          getLookupMetaKey(entry.id, entry.ip, entry.hostname)
                        ];
                      const rowClass = [
                        entry.enabled ? "row-active" : "row-disabled",
                        isSelected ? "row-selected" : "",
                        rowErrors.length > 0 ? "row-invalid" : "",
                      ]
                        .filter(Boolean)
                        .join(" ");
                      return (
                        <tr
                          key={entry.id}
                          className={rowClass}
                          aria-invalid={
                            rowErrors.length > 0 ? "true" : undefined
                          }
                        >
                          <td className="col-select">
                            <input
                              type="checkbox"
                              aria-label={`Select ${entry.hostname}`}
                              checked={isSelected}
                              onChange={() => handleToggleRowSelect(entry.id)}
                            />
                          </td>
                          <td className="col-status">
                        <button
                          type="button"
                          className={
                            entry.enabled
                              ? "status-pill status-active status-toggle"
                              : "status-pill status-disabled status-toggle"
                          }
                          aria-label={`Toggle ${entry.hostname}`}
                          aria-pressed={entry.enabled}
                          title={
                            entry.enabled
                              ? "Click to disable"
                              : "Click to enable"
                          }
                          onClick={() => handleToggleEntry(entry.id)}
                        >
                          {entry.enabled ? "Active" : "Disabled"}
                        </button>
                      </td>

                      {isEditing && editDraft ? (
                        <>
                          <td className="col-ip">
                            <input
                              type="text"
                              className="inline-input mono"
                              aria-label="Edit IP address"
                              value={editDraft.ip}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  ip: e.target.value,
                                })
                              }
                              onKeyDown={handleEditKeyDown}
                            />
                          </td>
                          <td className="col-hostname">
                            <input
                              type="text"
                              className="inline-input mono"
                              aria-label="Edit hostname"
                              value={editDraft.hostname}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  hostname: e.target.value,
                                })
                              }
                              onKeyDown={handleEditKeyDown}
                            />
                          </td>
                          <td className="col-comment">
                            <input
                              type="text"
                              className="inline-input"
                              aria-label="Edit comment"
                              value={editDraft.comment}
                              onChange={(e) =>
                                setEditDraft({
                                  ...editDraft,
                                  comment: e.target.value,
                                })
                              }
                              onKeyDown={handleEditKeyDown}
                            />
                          </td>
                          <td className="col-actions">
                            <div className="row-actions">
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                aria-label="Save changes"
                                onClick={handleSaveEdit}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                aria-label="Cancel edit"
                                onClick={() => setEditDraft(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="col-ip mono">
                            <div>{entry.ip}</div>
                            {lookupMeta && (
                              <div className="lookup-meta">
                                TTL {lookupMeta.ttl}s · {lookupMeta.serverName}
                              </div>
                            )}
                            {ipError && (
                              <div className="cell-error">{ipError.message}</div>
                            )}
                          </td>
                          <td className="col-hostname mono">
                            <div className="hostname-cell">
                              <span>{entry.hostname}</span>
                              {duplicateStatus && (
                                <span
                                  className={
                                    duplicateStatus === "conflict"
                                      ? "badge badge-conflict"
                                      : "badge badge-duplicate"
                                  }
                                >
                                  {duplicateStatus === "conflict"
                                    ? "Conflict"
                                    : "Duplicate"}
                                </span>
                              )}
                            </div>
                            {hostnameError && (
                              <div className="cell-error">
                                {hostnameError.message}
                              </div>
                            )}
                          </td>
                          <td className="col-comment">
                            {entry.comment ? (
                              entry.comment
                            ) : (
                              <span className="muted-dash">—</span>
                            )}
                            {commentError && (
                              <div className="cell-error">
                                {commentError.message}
                              </div>
                            )}
                          </td>
                          <td className="col-actions">
                            <div className="row-actions">
                              <button
                                type="button"
                                className="btn btn-sm"
                                aria-label={`Re-lookup ${entry.hostname}`}
                                title={`Re-lookup IP using ${selectedDnsServer.name}`}
                                disabled={relookupEntryId !== null}
                                onClick={() => void handleRelookupRow(entry)}
                              >
                                {relookupEntryId === entry.id
                                  ? "..."
                                  : "Re-lookup"}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm"
                                aria-label={`Edit ${entry.hostname}`}
                                onClick={() => handleStartEdit(entry)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-danger"
                                aria-label={`Delete ${entry.hostname}`}
                                onClick={() => handleDeleteEntry(entry.id)}
                              >
                                Delete
                              </button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
                  </tbody>
                </table>
                {totalPages > 1 && (
                  <div
                    className="pagination-bar"
                    role="navigation"
                    aria-label="Table pagination"
                  >
                    <span className="pagination-info">
                      Showing {safePage * PAGE_SIZE + 1}–
                      {Math.min((safePage + 1) * PAGE_SIZE, visibleEntries.length)}{" "}
                      of {visibleEntries.length}
                    </span>
                    <div className="pagination-controls">
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={safePage === 0}
                        onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                      >
                        Previous
                      </button>
                      <span className="pagination-page">
                        Page {safePage + 1} of {totalPages}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={safePage >= totalPages - 1}
                        onClick={() =>
                          setCurrentPage((p) => Math.min(totalPages - 1, p + 1))
                        }
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>

      {isAddOpen && (
        <div
          className="modal-backdrop"
          onKeyDown={(e) => {
            if (e.key === "Escape") handleCloseAdd();
          }}
        >
          <div
            className="modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-entry-title"
          >
            <h2 id="add-entry-title" className="modal-title">
              Add Host Entry
            </h2>
            <form onSubmit={handleAddSubmit} className="modal-form">
              <div className="form-field">
                <label htmlFor="add-ip">IP Address</label>
                <input
                  id="add-ip"
                  type="text"
                  className="mono"
                  placeholder="127.0.0.1"
                  value={addIp}
                  onChange={(e) => setAddIp(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="form-field">
                <label htmlFor="add-hostname">Hostname</label>
                <input
                  id="add-hostname"
                  type="text"
                  className="mono"
                  placeholder="example.local"
                  value={addHostname}
                  onChange={(e) => setAddHostname(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label htmlFor="add-comment">Comment (optional)</label>
                <input
                  id="add-comment"
                  type="text"
                  placeholder="Optional inline comment"
                  value={addComment}
                  onChange={(e) => setAddComment(e.target.value)}
                />
              </div>

              {addError && (
                <div className="form-error" role="alert">
                  {addError}
                </div>
              )}

              <div className="modal-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={handleCloseAdd}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submittingAdd}
                >
                  Add
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {dedupPreview !== null && (() => {
        const dedupTotalPages = Math.max(
          1,
          Math.ceil(dedupPreview.groups.length / DEDUP_PAGE_SIZE),
        );
        const safeDedupPage = Math.min(dedupPage, dedupTotalPages - 1);
        const dedupVisibleGroups =
          dedupPreview.groups.length <= DEDUP_PAGE_SIZE
            ? dedupPreview.groups
            : dedupPreview.groups.slice(
                safeDedupPage * DEDUP_PAGE_SIZE,
                (safeDedupPage + 1) * DEDUP_PAGE_SIZE,
              );
        return (
        <div
          className="modal-backdrop"
          onKeyDown={(e) => {
            if (e.key === "Escape") setDedupPreview(null);
          }}
        >
          <div
            className="modal-dialog modal-dialog-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dedup-preview-title"
          >
            <h2 id="dedup-preview-title" className="modal-title">
              Remove Duplicates &amp; Conflicts
            </h2>
            <p className="modal-description">
              Removing{" "}
              <strong>
                {dedupPreview.totalRemoved}{" "}
                {dedupPreview.totalRemoved === 1 ? "entry" : "entries"}
              </strong>{" "}
              across {dedupPreview.groups.length}{" "}
              {dedupPreview.groups.length === 1 ? "hostname" : "hostnames"}.
            </p>
            <div className="dedup-group-list">
              {dedupVisibleGroups.map((group) => (
                <section key={group.hostname} className="dedup-group">
                  <div className="dedup-group-header">
                    <span className="mono">{group.hostname}</span>
                    <span className="dedup-group-count">
                      {group.removed.length} to remove
                    </span>
                  </div>
                  <div className="dedup-row dedup-row-keep">
                    <span className="badge dedup-badge-keep">Keep</span>
                    <span
                      className={
                        group.survivor.enabled
                          ? "status-pill status-active"
                          : "status-pill status-disabled"
                      }
                    >
                      {group.survivor.enabled ? "Active" : "Disabled"}
                    </span>
                    <span className="mono">{group.survivor.ip}</span>
                    <span className="mono">{group.survivor.hostname}</span>
                    {group.survivor.comment && (
                      <span className="dedup-comment">
                        {group.survivor.comment}
                      </span>
                    )}
                  </div>
                  {group.removed.map((item) => (
                    <div
                      key={item.entry.id}
                      className="dedup-row dedup-row-remove"
                    >
                      <span className="badge dedup-badge-reason">
                        {formatDedupReason(item.reason)}
                      </span>
                      <span
                        className={
                          item.entry.enabled
                            ? "status-pill status-active"
                            : "status-pill status-disabled"
                        }
                      >
                        {item.entry.enabled ? "Active" : "Disabled"}
                      </span>
                      <span className="mono">{item.entry.ip}</span>
                      <span className="mono">{item.entry.hostname}</span>
                      {item.entry.comment && (
                        <span className="dedup-comment">
                          {item.entry.comment}
                        </span>
                      )}
                    </div>
                  ))}
                </section>
              ))}
            </div>
            {dedupTotalPages > 1 && (
              <div
                className="pagination-bar dedup-pagination"
                role="navigation"
                aria-label="Duplicate preview pagination"
              >
                <span className="pagination-info">
                  Showing {safeDedupPage * DEDUP_PAGE_SIZE + 1}–
                  {Math.min(
                    (safeDedupPage + 1) * DEDUP_PAGE_SIZE,
                    dedupPreview.groups.length,
                  )}{" "}
                  of {dedupPreview.groups.length} hostnames
                </span>
                <div className="pagination-controls">
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={safeDedupPage === 0}
                    onClick={() => setDedupPage((p) => Math.max(0, p - 1))}
                  >
                    Previous
                  </button>
                  <span className="pagination-page">
                    Page {safeDedupPage + 1} of {dedupTotalPages}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={safeDedupPage >= dedupTotalPages - 1}
                    onClick={() =>
                      setDedupPage((p) => Math.min(dedupTotalPages - 1, p + 1))
                    }
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="btn"
                onClick={() => setDedupPreview(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirmDedup}
              >
                Remove {dedupPreview.totalRemoved}{" "}
                {dedupPreview.totalRemoved === 1 ? "Entry" : "Entries"}
              </button>
            </div>
          </div>
        </div>
        );
      })()}

      {isRestoreOpen && (
        <div
          className="modal-backdrop"
          onKeyDown={(e) => {
            if (e.key === "Escape") handleCloseRestore();
          }}
        >
          <div
            className="modal-dialog modal-dialog-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="restore-backup-title"
          >
            <h2 id="restore-backup-title" className="modal-title">
              Restore Backup
            </h2>

            {restoreError && (
              <div className="form-error" role="alert">
                {restoreError}
              </div>
            )}

            {loadingBackups ? (
              <div className="modal-description" role="status">
                Loading backups...
              </div>
            ) : backups.length === 0 ? (
              <div className="modal-description">
                No backups available yet. Backups are created automatically when
                you save changes.
              </div>
            ) : (
              <div className="restore-layout">
                <div className="backup-list" role="list">
                  {backups.map((backup) => (
                    <button
                      key={backup.id}
                      type="button"
                      className={
                        selectedBackupId === backup.id
                          ? "backup-item backup-item-selected"
                          : "backup-item"
                      }
                      onClick={() => void loadBackupPreview(backup.id)}
                    >
                      <span className="backup-timestamp mono">
                        {backup.createdAt || backup.filename}
                      </span>
                      <span className="backup-meta">
                        {backup.sizeBytes} bytes
                        {backup.sourcePath ? ` · ${backup.sourcePath}` : ""}
                      </span>
                    </button>
                  ))}
                </div>

                <div className="backup-preview">
                  <div className="backup-preview-header">Preview</div>
                  {loadingPreview ? (
                    <div className="modal-description">Loading preview...</div>
                  ) : backupPreview ? (
                    <pre className="backup-preview-code mono">
                      {backupPreview.rawText}
                    </pre>
                  ) : (
                    <div className="modal-description">
                      Select a backup to preview its contents.
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn"
                onClick={handleCloseRestore}
                disabled={restoringBackup}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleConfirmRestore()}
                disabled={!selectedBackupId || restoringBackup || loadingBackups}
              >
                Restore
              </button>
            </div>
          </div>
        </div>
      )}

      {isUrlModalOpen && (
        <div
          className="modal-backdrop"
          onKeyDown={(e) => {
            if (e.key === "Escape") handleCloseUrlModal();
          }}
        >
          <div
            className={
              urlModalMode === "bulk"
                ? "modal-dialog modal-dialog-wide"
                : "modal-dialog"
            }
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-url-title"
          >
            <div className="modal-header-row">
              <h2 id="add-url-title" className="modal-title">
                Add from URL
              </h2>
              <div
                className="view-toggle"
                role="group"
                aria-label="Add from URL mode"
              >
                <button
                  type="button"
                  className={
                    urlModalMode === "single"
                      ? "view-toggle-btn active"
                      : "view-toggle-btn"
                  }
                  aria-pressed={urlModalMode === "single"}
                  onClick={() => setUrlModalMode("single")}
                  disabled={urlLookupLoading || bulkApplying}
                >
                  Single
                </button>
                <button
                  type="button"
                  className={
                    urlModalMode === "bulk"
                      ? "view-toggle-btn active"
                      : "view-toggle-btn"
                  }
                  aria-pressed={urlModalMode === "bulk"}
                  onClick={() => setUrlModalMode("bulk")}
                  disabled={urlLookupLoading || bulkApplying}
                >
                  Bulk
                </button>
              </div>
            </div>

            {urlModalMode === "single" ? (
              <form onSubmit={handleUrlLookupSubmit} className="modal-form">
                <div className="form-field">
                  <label htmlFor="url-lookup-input">URL or Domain</label>
                  <input
                    id="url-lookup-input"
                    type="text"
                    className="mono"
                    placeholder="https://example.com/path or example.com"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    autoFocus
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="dns-server-select">DNS Server</label>
                  <div className="dns-select-row">
                    <select
                      id="dns-server-select"
                      value={selectedDnsServer.id}
                      onChange={(e) => void handleDnsServerChange(e.target.value)}
                    >
                      <optgroup label="DNS-over-HTTPS (DoH)">
                        {dohServers.map((server) => (
                          <option key={server.id} value={server.id}>
                            {server.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Standard DNS (UDP/TCP :53)">
                        {udpServers.map((server) => (
                          <option key={server.id} value={server.id}>
                            {server.name}
                          </option>
                        ))}
                      </optgroup>
                      {customDnsServers.length > 0 && (
                        <optgroup label="Custom DNS Servers">
                          {customDnsServers.map((server) => (
                            <option key={server.id} value={server.id}>
                              {server.name} (
                              {server.protocol === "doh" ? "DoH" : "UDP/TCP"})
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setIsDnsManagerOpen(true)}
                      disabled={urlLookupLoading}
                    >
                      Manage DNS Servers
                    </button>
                  </div>
                </div>

                {urlLookupError && (
                  <div className="form-error" role="alert">
                    {urlLookupError}
                  </div>
                )}

                <div className="modal-actions">
                  <button
                    type="button"
                    className="btn"
                    onClick={handleCloseUrlModal}
                    disabled={urlLookupLoading}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={urlLookupLoading}
                  >
                    {urlLookupLoading ? "Looking up..." : "Lookup"}
                  </button>
                </div>
              </form>
            ) : (
              <BulkUrlPanel
                selectedDnsServer={selectedDnsServer}
                dohServers={dohServers}
                udpServers={udpServers}
                customDnsServers={customDnsServers}
                onDnsServerChange={(id) => void handleDnsServerChange(id)}
                onOpenDnsManager={() => setIsDnsManagerOpen(true)}
                onApplyAll={handleApplyBulkEntries}
                onCancel={handleCloseUrlModal}
                applying={bulkApplying}
              />
            )}
          </div>
        </div>
      )}

      {ipPicker && (
        <div
          className="modal-backdrop"
          onKeyDown={(e) => {
            if (e.key === "Escape") setIpPicker(null);
          }}
        >
          <div
            className="modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ip-picker-title"
          >
            <h2 id="ip-picker-title" className="modal-title">
              Select IP Address
            </h2>
            <p className="modal-description">
              Multiple IPv4 records returned for{" "}
              <strong className="mono">{ipPicker.hostname}</strong> via{" "}
              {ipPicker.serverName}.
            </p>
            <ul className="ip-picker-list">
              {ipPicker.records.map((record) => (
                <li key={record.ip} className="ip-picker-item">
                  <div>
                    <div className="mono">{record.ip}</div>
                    <div className="lookup-meta">TTL {record.ttl}s</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => void handlePickIp(record)}
                  >
                    Select
                  </button>
                </li>
              ))}
            </ul>
            <div className="modal-actions">
              <button
                type="button"
                className="btn"
                onClick={() => setIpPicker(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handlePickIp(ipPicker.records[0])}
              >
                Use First IP
              </button>
            </div>
          </div>
        </div>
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

      {pendingUnsavedAction !== null && (
        <div
          className="modal-backdrop"
          onKeyDown={(e) => {
            if (e.key === "Escape") handleUnsavedCancel();
          }}
        >
          <div
            className="modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="unsaved-changes-title"
          >
            <h2 id="unsaved-changes-title" className="modal-title">
              Unsaved Changes
            </h2>
            <p className="modal-description">
              {pendingUnsavedAction === "close"
                ? "You have unsaved changes. Save them before closing?"
                : pendingUnsavedAction === "restore"
                  ? "You have unsaved changes. Save them before restoring a backup?"
                  : "You have unsaved changes. Save them before opening another file?"}
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn"
                onClick={handleUnsavedCancel}
                disabled={saving}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void handleUnsavedDiscard()}
                disabled={saving}
              >
                Discard
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleUnsavedSave()}
                disabled={saving}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;

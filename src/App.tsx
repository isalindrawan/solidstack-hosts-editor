import {
  useCallback,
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
  type DnsARecord,
  type DnsLookupResult,
  type DnsServer,
  type HostEntry,
  type HostsDocument,
  type LoadedHosts,
  type LookupMetadata,
  type SavedHosts,
  type ThemePreference,
  type UpsertResult,
  type ValidationError,
} from "./types";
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
}

interface FeedbackBanner {
  kind: "success" | "error";
  message: string;
}

type PendingUnsavedAction = "open" | "close";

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

function documentsEqual(a: HostsDocument, b: HostsDocument): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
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
  const [savedDocument, setSavedDocument] = useState<HostsDocument | null>(null);
  const [history, setHistory] = useState<DocumentHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [themePreference, setThemePreference] =
    useState<ThemePreference>("system");
  const [dnsServers, setDnsServers] = useState<DnsServer[]>(BUILTIN_DNS_PRESETS);
  const [selectedDnsServerId, setSelectedDnsServerId] = useState<string>(
    DEFAULT_DNS_SERVER_ID,
  );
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
  const [urlInput, setUrlInput] = useState("");
  const [urlLookupLoading, setUrlLookupLoading] = useState(false);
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

  const isDirty = Boolean(
    history && savedDocument && !documentsEqual(history.present, savedDocument),
  );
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
    setLookupMetaByEntryId({});
    setFeedbackBanner(null);
    setValidationErrors([]);
    setSaveError(null);
    setError(null);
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

      if (
        presetsResult.status === "fulfilled" &&
        Array.isArray(presetsResult.value) &&
        presetsResult.value.length > 0
      ) {
        setDnsServers(presetsResult.value);
      }

      if (settingsResult.status === "fulfilled" && settingsResult.value) {
        setThemePreference(settingsResult.value.theme);
        if (settingsResult.value.selectedDnsServerId) {
          setSelectedDnsServerId(settingsResult.value.selectedDnsServerId);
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

  const handleUndo = useCallback(() => {
    setEditDraft(null);
    setValidationErrors([]);
    setSaveError(null);
    setHistory((prev) => {
      if (!prev || prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      return {
        past: prev.past.slice(0, -1),
        present: previous,
        future: [prev.present, ...prev.future],
      };
    });
  }, []);

  const handleRedo = useCallback(() => {
    setEditDraft(null);
    setValidationErrors([]);
    setSaveError(null);
    setHistory((prev) => {
      if (!prev || prev.future.length === 0) return prev;
      const [next, ...rest] = prev.future;
      return {
        past: [...prev.past, prev.present],
        present: next,
        future: rest,
      };
    });
  }, []);

  const performSave = useCallback(
    async (targetPath: string): Promise<boolean> => {
      if (!history || saving) return false;

      const docToSave = history.present;
      setSaving(true);
      setValidationErrors([]);
      setSaveError(null);

      try {
        const saved = await invoke<SavedHosts>("save_hosts", {
          path: targetPath,
          document: docToSave,
        });
        setFileMeta({
          path: saved.path,
          isSystemHosts: saved.isSystemHosts,
        });
        setSavedDocument(docToSave);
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
    [history, saving],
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

  const handleUnsavedCancel = useCallback(() => {
    setPendingUnsavedAction(null);
  }, []);

  const handleUnsavedDiscard = useCallback(async () => {
    const action = pendingUnsavedAction;
    setPendingUnsavedAction(null);
    if (action === "open") {
      await performOpenDialog();
    } else if (action === "close") {
      try {
        await getCurrentWindow().destroy();
      } catch {
        // Ignore if window API is unavailable.
      }
    }
  }, [pendingUnsavedAction, performOpenDialog]);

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
    } else if (action === "close") {
      try {
        await getCurrentWindow().destroy();
      } catch {
        // Ignore if window API is unavailable.
      }
    }
  }, [fileMeta, pendingUnsavedAction, performOpenDialog, performSave]);

  useEffect(() => {
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (
        isAddOpen ||
        isUrlModalOpen ||
        ipPicker !== null ||
        pendingUnsavedAction !== null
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
    isUrlModalOpen,
    ipPicker,
    pendingUnsavedAction,
  ]);

  const selectedDnsServer = useMemo(
    () =>
      dnsServers.find((s) => s.id === selectedDnsServerId) ??
      dnsServers[0] ??
      BUILTIN_DNS_PRESETS[0],
    [dnsServers, selectedDnsServerId],
  );

  const dohServers = useMemo(
    () => dnsServers.filter((s) => s.protocol === "doh"),
    [dnsServers],
  );

  const udpServers = useMemo(
    () => dnsServers.filter((s) => s.protocol === "udp_tcp"),
    [dnsServers],
  );

  async function persistSettings(next: {
    theme: ThemePreference;
    selectedDnsServerId: string;
  }) {
    try {
      await invoke<AppSettings>("save_settings", { settings: next });
    } catch {
      // Settings still apply in-memory even if persisting fails.
    }
  }

  async function handleThemeChange(nextTheme: ThemePreference) {
    setThemePreference(nextTheme);
    await persistSettings({ theme: nextTheme, selectedDnsServerId });
  }

  async function handleDnsServerChange(nextServerId: string) {
    setSelectedDnsServerId(nextServerId);
    await persistSettings({
      theme: themePreference,
      selectedDnsServerId: nextServerId,
    });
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
        [result.entry.id]: {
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

  function handleOpenUrlModal() {
    setEditDraft(null);
    setUrlInput("");
    setUrlLookupError(null);
    setIsUrlModalOpen(true);
  }

  function handleCloseUrlModal() {
    setIsUrlModalOpen(false);
    setUrlLookupError(null);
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
    const { hostname, serverName } = ipPicker;
    setIpPicker(null);
    await applyResolvedIp(hostname, record, serverName);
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
        await applyResolvedIp(
          result.hostname,
          result.records[0],
          result.serverName,
        );
      } else {
        setIpPicker({
          hostname: result.hostname,
          serverName: result.serverName,
          records: result.records,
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

  const entries: HostEntry[] = history
    ? history.present.nodes.filter(
        (node): node is HostEntry => node.kind === "entry",
      )
    : [];

  const errorsByEntryId = useMemo(() => {
    const map = new Map<string, ValidationError[]>();
    for (const err of validationErrors) {
      const list = map.get(err.entryId) ?? [];
      list.push(err);
      map.set(err.entryId, list);
    }
    return map;
  }, [validationErrors]);

  const canUndo = Boolean(history && history.past.length > 0);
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
                <span className="toolbar-divider" aria-hidden="true" />
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleOpenAdd}
                >
                  Add Entry
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={handleOpenUrlModal}
                >
                  Add from URL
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

        {!loading && !error && (validationErrors.length > 0 || saveError) && (
          <div className="validation-banner" role="alert">
            {validationErrors.length > 0 ? (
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

        {!loading && !error && entries.length === 0 && (
          <div className="status-panel">
            No host entries found in this hosts file.
          </div>
        )}

        {!loading && !error && entries.length > 0 && (
          <div className="table-container">
            <table className="hosts-table">
              <thead>
                <tr>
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
                {entries.map((entry) => {
                  const isEditing = editDraft?.id === entry.id;
                  const rowErrors = errorsByEntryId.get(entry.id) ?? [];
                  const ipError = rowErrors.find((e) => e.field === "ip");
                  const hostnameError = rowErrors.find(
                    (e) => e.field === "hostname",
                  );
                  const rowClass = [
                    entry.enabled ? "row-active" : "row-disabled",
                    rowErrors.length > 0 ? "row-invalid" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");
                  return (
                    <tr
                      key={entry.id}
                      className={rowClass}
                      aria-invalid={rowErrors.length > 0 ? "true" : undefined}
                    >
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
                            {lookupMetaByEntryId[entry.id] && (
                              <div className="lookup-meta">
                                TTL {lookupMetaByEntryId[entry.id].ttl}s ·{" "}
                                {lookupMetaByEntryId[entry.id].serverName}
                              </div>
                            )}
                            {ipError && (
                              <div className="cell-error">{ipError.message}</div>
                            )}
                          </td>
                          <td className="col-hostname mono">
                            <div>{entry.hostname}</div>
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
          </div>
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

      {isUrlModalOpen && (
        <div
          className="modal-backdrop"
          onKeyDown={(e) => {
            if (e.key === "Escape") handleCloseUrlModal();
          }}
        >
          <div
            className="modal-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-url-title"
          >
            <h2 id="add-url-title" className="modal-title">
              Add from URL
            </h2>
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
                </select>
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

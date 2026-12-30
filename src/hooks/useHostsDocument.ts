import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  extractErrorMessage,
  isValidationSaveError,
} from "@/helpers/errorUtils";
import {
  documentsEqual,
  normalizeLineEndings,
} from "@/helpers/hostsDocument";
import { mergeImportedDocument } from "@/helpers/hostsFilters";
import {
  exportHosts,
  loadHosts,
  openHostsFileDialog,
  parseRawHosts,
  readHostsForImport,
  saveHosts,
  saveHostsFileDialog,
  serializeHosts,
  upsertHostEntry,
} from "@/services/hostsService";
import type {
  DocumentHistory,
  EditorView,
  FeedbackBanner,
  FileMeta,
  PendingUnsavedAction,
} from "@/types/editorState";
import type {
  HostsDocument,
  ImportHostsPreview,
  LoadedHosts,
  RawSyntaxError,
  ValidationError,
} from "@/types/hostsApi";

export interface BeforeEditMutationOptions {
  clearSelection?: boolean;
}

export interface UseHostsDocumentOptions {
  autoFlushDns: boolean;
  onStatusNotice: (notice: FeedbackBanner) => void;
  onResetDependentState: () => void;
  onAfterCommit: () => void;
  onRunRestoreAction: () => Promise<void>;
  onBeforeEditMutation: (options?: BeforeEditMutationOptions) => void;
}

export interface UseHostsDocumentResult {
  fileMeta: FileMeta | null;
  savedDocument: HostsDocument | null;
  history: DocumentHistory | null;
  loading: boolean;
  setLoading: Dispatch<SetStateAction<boolean>>;
  error: string | null;
  setError: Dispatch<SetStateAction<string | null>>;
  saving: boolean;
  validationErrors: ValidationError[];
  saveError: string | null;
  setSaveError: Dispatch<SetStateAction<string | null>>;
  pendingUnsavedAction: PendingUnsavedAction | null;
  setPendingUnsavedAction: Dispatch<
    SetStateAction<PendingUnsavedAction | null>
  >;
  importPreview: ImportHostsPreview | null;
  setImportPreview: Dispatch<SetStateAction<ImportHostsPreview | null>>;
  viewMode: EditorView;
  rawText: string;
  setRawText: Dispatch<SetStateAction<string>>;
  rawBaselineText: string;
  rawSyntaxErrors: RawSyntaxError[];
  setRawSyntaxErrors: Dispatch<SetStateAction<RawSyntaxError[]>>;
  syncingView: boolean;
  isDirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  applyLoadedHosts: (loaded: LoadedHosts) => void;
  loadHostsFile: (path?: string) => Promise<void>;
  commitDocument: (next: HostsDocument) => void;
  syncRawFromDocument: (doc: HostsDocument) => Promise<void>;
  syncRawToDocument: () => Promise<HostsDocument | null>;
  handleSwitchToRaw: () => Promise<void>;
  handleSwitchToTable: () => Promise<void>;
  handleUndo: () => void;
  handleRedo: () => void;
  handleSaveClick: () => void;
  handleOpenClick: () => void;
  handleSaveAsClick: () => Promise<void>;
  handleExportClick: () => Promise<void>;
  handleImportClick: () => Promise<void>;
  handleConfirmImportMerge: () => void;
  handleConfirmImportReplace: () => void;
  handleUnsavedCancel: () => void;
  handleUnsavedDiscard: () => Promise<void>;
  handleUnsavedSave: () => Promise<void>;
  isAddOpen: boolean;
  addIp: string;
  setAddIp: Dispatch<SetStateAction<string>>;
  addHostname: string;
  setAddHostname: Dispatch<SetStateAction<string>>;
  addComment: string;
  setAddComment: Dispatch<SetStateAction<string>>;
  addError: string | null;
  submittingAdd: boolean;
  handleOpenAdd: () => void;
  handleCloseAdd: () => void;
  handleAddSubmit: (e: FormEvent) => Promise<void>;
}

/** Manage hosts document state, undo/redo history, raw/table view sync, file I/O, unsaved-changes guard, and the Add Entry dialog. */
export function useHostsDocument({
  autoFlushDns,
  onStatusNotice,
  onResetDependentState,
  onAfterCommit,
  onRunRestoreAction,
  onBeforeEditMutation,
}: UseHostsDocumentOptions): UseHostsDocumentResult {
  const [fileMeta, setFileMeta] = useState<FileMeta | null>(null);
  const [savedDocument, setSavedDocument] = useState<HostsDocument | null>(
    null,
  );
  const [history, setHistory] = useState<DocumentHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [validationErrors, setValidationErrors] = useState<ValidationError[]>(
    [],
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingUnsavedAction, setPendingUnsavedAction] =
    useState<PendingUnsavedAction | null>(null);
  const [importPreview, setImportPreview] = useState<ImportHostsPreview | null>(
    null,
  );

  const [viewMode, setViewMode] = useState<EditorView>("table");
  const [rawText, setRawText] = useState("");
  const [rawBaselineText, setRawBaselineText] = useState("");
  const [rawSyntaxErrors, setRawSyntaxErrors] = useState<RawSyntaxError[]>([]);
  const [syncingView, setSyncingView] = useState(false);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addIp, setAddIp] = useState("");
  const [addHostname, setAddHostname] = useState("");
  const [addComment, setAddComment] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [submittingAdd, setSubmittingAdd] = useState(false);

  const callbacksRef = useRef({
    onStatusNotice,
    onResetDependentState,
    onAfterCommit,
    onRunRestoreAction,
    onBeforeEditMutation,
  });
  callbacksRef.current = {
    onStatusNotice,
    onResetDependentState,
    onAfterCommit,
    onRunRestoreAction,
    onBeforeEditMutation,
  };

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

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let disposed = false;

    /** Register the Tauri window close guard to prompt before discarding unsaved edits. */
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

  /** Reset editor state and dependent views from a freshly loaded hosts payload. */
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
    callbacksRef.current.onResetDependentState();
    setImportPreview(null);
    setValidationErrors([]);
    setSaveError(null);
    setError(null);
    setViewMode("table");
    const normalizedRaw = normalizeLineEndings(loaded.rawText);
    setRawText(normalizedRaw);
    setRawBaselineText(normalizedRaw);
    setRawSyntaxErrors([]);
  }, []);

  /** Load a hosts file from disk (or default system path) and apply it to editor state. */
  const loadHostsFile = useCallback(
    async (path?: string) => {
      try {
        const loaded = await loadHosts(path);
        applyLoadedHosts(loaded);
      } catch (err) {
        setError(extractErrorMessage(err));
      }
    },
    [applyLoadedHosts],
  );

  /** Push a new document snapshot onto the undo stack and clear transient validation/save errors. */
  const commitDocument = useCallback((next: HostsDocument) => {
    setValidationErrors([]);
    setSaveError(null);
    callbacksRef.current.onAfterCommit();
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

  /** Serialize a structured document into raw editor text and reset raw syntax errors. */
  const syncRawFromDocument = useCallback(async (doc: HostsDocument) => {
    try {
      const serialized = normalizeLineEndings(await serializeHosts(doc));
      setRawText(serialized);
      setRawBaselineText(serialized);
      setRawSyntaxErrors([]);
    } catch (err) {
      setSaveError(extractErrorMessage(err));
    }
  }, []);

  /** Parse modified raw editor text back into the structured document, or surface syntax errors. */
  const syncRawToDocument =
    useCallback(async (): Promise<HostsDocument | null> => {
      if (!history) return null;
      if (viewMode !== "raw" || rawText === rawBaselineText) {
        return history.present;
      }

      try {
        const parsed = await parseRawHosts(rawText);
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

  /** Serialize the current document and switch the editor into raw text mode. */
  const handleSwitchToRaw = useCallback(async () => {
    if (viewMode === "raw" || !history || syncingView) return;
    callbacksRef.current.onBeforeEditMutation();
    setSaveError(null);
    setSyncingView(true);
    try {
      const serialized = normalizeLineEndings(
        await serializeHosts(history.present),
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

  /** Parse any pending raw edits and switch the editor back into table mode. */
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

  /** Revert unsynced raw edits or step backward one snapshot in document history. */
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
    callbacksRef.current.onBeforeEditMutation();
    callbacksRef.current.onAfterCommit();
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

  /** Step forward one snapshot in document redo history and sync raw view if active. */
  const handleRedo = useCallback(() => {
    if (!history || history.future.length === 0) return;
    const [next, ...rest] = history.future;
    callbacksRef.current.onBeforeEditMutation();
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

  /** Sync raw edits if needed, save the hosts document to targetPath, and handle validation or flush feedback. */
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

        const saved = await saveHosts(targetPath, docToSave, autoFlushDns);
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
          callbacksRef.current.onStatusNotice({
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

  /** Save the current hosts document to its active file path. */
  const handleSaveClick = useCallback(() => {
    if (!fileMeta) return;
    void performSave(fileMeta.path);
  }, [fileMeta, performSave]);

  /** Open the native file picker and load the selected hosts file. */
  const performOpenDialog = useCallback(async () => {
    try {
      const selected = await openHostsFileDialog("Open Hosts File");
      if (selected) {
        await loadHostsFile(selected);
      }
    } catch (err) {
      setSaveError(extractErrorMessage(err));
    }
  }, [loadHostsFile]);

  /** Prompt for unsaved changes when dirty before opening a different hosts file. */
  const handleOpenClick = useCallback(() => {
    if (isDirty) {
      setPendingUnsavedAction("open");
      return;
    }
    void performOpenDialog();
  }, [isDirty, performOpenDialog]);

  /** Prompt for a destination path and save the current hosts document there. */
  const handleSaveAsClick = useCallback(async () => {
    if (!history || saving) return;
    try {
      const selected = await saveHostsFileDialog(
        "Save Hosts File As",
        fileMeta?.path,
      );
      if (selected) {
        await performSave(selected);
      }
    } catch (err) {
      setSaveError(extractErrorMessage(err));
    }
  }, [fileMeta, history, performSave, saving]);

  /** Sync pending raw edits and export the current hosts document to a chosen path. */
  const handleExportClick = useCallback(async () => {
    if (!history || saving) return;
    setValidationErrors([]);
    setSaveError(null);

    const docToExport = await syncRawToDocument();
    if (!docToExport) return;

    try {
      const selected = await saveHostsFileDialog(
        "Export Hosts File",
        "hosts.txt",
      );
      if (!selected) return;

      const exportedPath = await exportHosts(selected, docToExport);
      callbacksRef.current.onStatusNotice({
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

  /** Sync pending raw edits, pick a hosts file to import, and open the import preview dialog. */
  const handleImportClick = useCallback(async () => {
    if (!history || saving) return;
    setSaveError(null);

    const synced = await syncRawToDocument();
    if (!synced) return;

    try {
      const selected = await openHostsFileDialog("Import Hosts File");
      if (!selected) return;

      const preview = await readHostsForImport(selected);
      setImportPreview(preview);
    } catch (err) {
      callbacksRef.current.onStatusNotice({
        kind: "error",
        message: extractErrorMessage(err),
      });
    }
  }, [history, saving, syncRawToDocument]);

  /** Merge imported entries into the current document and report the imported count. */
  const handleConfirmImportMerge = useCallback(() => {
    if (!history || !importPreview) return;
    callbacksRef.current.onBeforeEditMutation();
    const merged = mergeImportedDocument(history.present, importPreview.document);
    commitDocument(merged);
    if (viewMode === "raw") {
      void syncRawFromDocument(merged);
    }
    callbacksRef.current.onStatusNotice({
      kind: "success",
      message: `Merged ${importPreview.entryCount} ${importPreview.entryCount === 1 ? "entry" : "entries"} from ${importPreview.path}.`,
    });
    setImportPreview(null);
  }, [commitDocument, history, importPreview, syncRawFromDocument, viewMode]);

  /** Replace the current document with the imported hosts file and clear table selection. */
  const handleConfirmImportReplace = useCallback(() => {
    if (!history || !importPreview) return;
    callbacksRef.current.onBeforeEditMutation({ clearSelection: true });
    commitDocument(importPreview.document);
    if (viewMode === "raw") {
      void syncRawFromDocument(importPreview.document);
    }
    callbacksRef.current.onStatusNotice({
      kind: "success",
      message: `Replaced editor contents with ${importPreview.entryCount} ${importPreview.entryCount === 1 ? "entry" : "entries"} from ${importPreview.path}.`,
    });
    setImportPreview(null);
  }, [commitDocument, history, importPreview, syncRawFromDocument, viewMode]);

  /** Dismiss the unsaved-changes confirmation dialog without proceeding. */
  const handleUnsavedCancel = useCallback(() => {
    setPendingUnsavedAction(null);
  }, []);

  /** Discard unsaved edits and proceed with the deferred open, restore, or window close action. */
  const handleUnsavedDiscard = useCallback(async () => {
    const action = pendingUnsavedAction;
    setPendingUnsavedAction(null);
    if (action === "open") {
      await performOpenDialog();
    } else if (action === "restore") {
      await callbacksRef.current.onRunRestoreAction();
    } else if (action === "close") {
      try {
        await getCurrentWindow().destroy();
      } catch {
        // Ignore if window API is unavailable.
      }
    }
  }, [pendingUnsavedAction, performOpenDialog]);

  /** Save unsaved edits and, on success, proceed with the deferred open, restore, or window close action. */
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
      await callbacksRef.current.onRunRestoreAction();
    } else if (action === "close") {
      try {
        await getCurrentWindow().destroy();
      } catch {
        // Ignore if window API is unavailable.
      }
    }
  }, [fileMeta, pendingUnsavedAction, performOpenDialog, performSave]);

  /** Reset Add Entry dialog fields, cancel inline table editing, and open the dialog. */
  function handleOpenAdd() {
    callbacksRef.current.onBeforeEditMutation();
    setAddIp("");
    setAddHostname("");
    setAddComment("");
    setAddError(null);
    setIsAddOpen(true);
  }

  /** Close the Add Entry dialog and clear its form error. */
  function handleCloseAdd() {
    setIsAddOpen(false);
    setAddError(null);
  }

  /** Validate Add Entry inputs, upsert the entry via backend service, and commit the updated document. */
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
      const result = await upsertHostEntry(
        history.present,
        trimmedIp,
        trimmedHostname,
        addComment.trim() || null,
      );
      commitDocument(result.document);
      setIsAddOpen(false);
    } catch (err) {
      setAddError(extractErrorMessage(err));
    } finally {
      setSubmittingAdd(false);
    }
  }

  const canUndo = Boolean(history && (history.past.length > 0 || hasRawEdits));
  const canRedo = Boolean(history && history.future.length > 0);

  return {
    fileMeta,
    savedDocument,
    history,
    loading,
    setLoading,
    error,
    setError,
    saving,
    validationErrors,
    saveError,
    setSaveError,
    pendingUnsavedAction,
    setPendingUnsavedAction,
    importPreview,
    setImportPreview,
    viewMode,
    rawText,
    setRawText,
    rawBaselineText,
    rawSyntaxErrors,
    setRawSyntaxErrors,
    syncingView,
    isDirty,
    canUndo,
    canRedo,
    applyLoadedHosts,
    loadHostsFile,
    commitDocument,
    syncRawFromDocument,
    syncRawToDocument,
    handleSwitchToRaw,
    handleSwitchToTable,
    handleUndo,
    handleRedo,
    handleSaveClick,
    handleOpenClick,
    handleSaveAsClick,
    handleExportClick,
    handleImportClick,
    handleConfirmImportMerge,
    handleConfirmImportReplace,
    handleUnsavedCancel,
    handleUnsavedDiscard,
    handleUnsavedSave,
    isAddOpen,
    addIp,
    setAddIp,
    addHostname,
    setAddHostname,
    addComment,
    setAddComment,
    addError,
    submittingAdd,
    handleOpenAdd,
    handleCloseAdd,
    handleAddSubmit,
  };
}

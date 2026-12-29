import { useCallback, useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  HostEntry,
  HostsDocument,
  LoadedHosts,
  ThemePreference,
  UpsertResult,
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

  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addIp, setAddIp] = useState("");
  const [addHostname, setAddHostname] = useState("");
  const [addComment, setAddComment] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [submittingAdd, setSubmittingAdd] = useState(false);

  useEffect(() => {
    let active = true;

    async function initialize() {
      const [hostsResult, settingsResult] = await Promise.allSettled([
        invoke<LoadedHosts>("load_hosts"),
        invoke<AppSettings>("load_settings"),
      ]);

      if (!active) return;

      if (settingsResult.status === "fulfilled" && settingsResult.value) {
        setThemePreference(settingsResult.value.theme);
      }

      if (hostsResult.status === "fulfilled") {
        const loaded = hostsResult.value;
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
        setError(null);
      } else {
        const message =
          hostsResult.reason instanceof Error
            ? hostsResult.reason.message
            : String(hostsResult.reason);
        setError(message);
      }

      setLoading(false);
    }

    initialize();
    return () => {
      active = false;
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

  useEffect(() => {
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (isAddOpen || isEditableTarget(e.target)) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

      const key = e.key.toLowerCase();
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
  }, [handleUndo, handleRedo, isAddOpen]);

  async function handleThemeChange(nextTheme: ThemePreference) {
    setThemePreference(nextTheme);
    try {
      await invoke<AppSettings>("save_settings", {
        settings: { theme: nextTheme },
      });
    } catch {
      // Theme still applies in-memory even if persisting settings fails.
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

  const isDirty = Boolean(
    history && savedDocument && !documentsEqual(history.present, savedDocument),
  );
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
          {history && (
            <div className="toolbar-actions">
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
            </div>
          )}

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
                  return (
                    <tr
                      key={entry.id}
                      className={entry.enabled ? "row-active" : "row-disabled"}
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
                          <td className="col-ip mono">{entry.ip}</td>
                          <td className="col-hostname mono">
                            {entry.hostname}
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
    </div>
  );
}

export default App;

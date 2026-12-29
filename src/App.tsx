import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  HostEntry,
  LoadedHosts,
  ThemePreference,
} from "./types";
import "./App.css";

function getSystemTheme(): "dark" | "light" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function resolveTheme(preference: ThemePreference): "dark" | "light" {
  return preference === "system" ? getSystemTheme() : preference;
}

function App() {
  const [loadedHosts, setLoadedHosts] = useState<LoadedHosts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [themePreference, setThemePreference] =
    useState<ThemePreference>("system");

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
        setLoadedHosts(hostsResult.value);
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

  const entries: HostEntry[] = loadedHosts
    ? loadedHosts.document.nodes.filter(
        (node): node is HostEntry => node.kind === "entry",
      )
    : [];

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-title-group">
          <h1 className="app-title">Windows Hosts Editor</h1>
          {loadedHosts && (
            <div className="file-meta">
              <span className="file-path" title={loadedHosts.path}>
                {loadedHosts.path}
              </span>
              {loadedHosts.isSystemHosts && (
                <span className="badge badge-system">System</span>
              )}
              <span className="entry-count">
                {entries.length} {entries.length === 1 ? "entry" : "entries"}
              </span>
            </div>
          )}
        </div>

        <div className="header-controls">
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
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => (
                  <tr
                    key={entry.id}
                    className={entry.enabled ? "row-active" : "row-disabled"}
                  >
                    <td className="col-status">
                      <span
                        className={
                          entry.enabled
                            ? "status-pill status-active"
                            : "status-pill status-disabled"
                        }
                      >
                        {entry.enabled ? "Active" : "Disabled"}
                      </span>
                    </td>
                    <td className="col-ip mono">{entry.ip}</td>
                    <td className="col-hostname mono">{entry.hostname}</td>
                    <td className="col-comment">
                      {entry.comment ? (
                        entry.comment
                      ) : (
                        <span className="muted-dash">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;

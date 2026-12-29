import { useMemo, useState, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { DnsARecord, DnsLookupResult, DnsServer } from "./types";

export interface BulkReadyEntry {
  hostname: string;
  record: DnsARecord;
  serverName: string;
}

interface BulkRowState {
  result: DnsLookupResult;
  selectedIp: string;
  skipped: boolean;
  retrying: boolean;
}

interface BulkUrlPanelProps {
  selectedDnsServer: DnsServer;
  dohServers: DnsServer[];
  udpServers: DnsServer[];
  customDnsServers: DnsServer[];
  onDnsServerChange: (serverId: string) => void;
  onOpenDnsManager: () => void;
  onApplyAll: (items: BulkReadyEntry[]) => Promise<void>;
  onCancel: () => void;
  applying: boolean;
}

function isRowFailed(result: DnsLookupResult): boolean {
  return Boolean(result.error) || result.records.length === 0;
}

function getRowLabel(result: DnsLookupResult): string {
  return result.hostname || result.input;
}

export function BulkUrlPanel({
  selectedDnsServer,
  dohServers,
  udpServers,
  customDnsServers,
  onDnsServerChange,
  onOpenDnsManager,
  onApplyAll,
  onCancel,
  applying,
}: BulkUrlPanelProps) {
  const [bulkInput, setBulkInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rows, setRows] = useState<BulkRowState[]>([]);

  const readyItems = useMemo<BulkReadyEntry[]>(() => {
    const items: BulkReadyEntry[] = [];
    for (const row of rows) {
      if (row.skipped || isRowFailed(row.result)) continue;
      const record =
        row.result.records.find((r) => r.ip === row.selectedIp) ??
        row.result.records[0];
      if (!record) continue;
      items.push({
        hostname: row.result.hostname,
        record,
        serverName: row.result.serverName,
      });
    }
    return items;
  }, [rows]);

  const failedCount = useMemo(
    () => rows.filter((row) => !row.skipped && isRowFailed(row.result)).length,
    [rows],
  );

  async function handleLookupAll(e: FormEvent) {
    e.preventDefault();
    if (loading || applying) return;

    if (!bulkInput.trim()) {
      setError("Enter at least one URL or domain name.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const inputs = bulkInput.split(/\r?\n/);
      const results = await invoke<DnsLookupResult[]>("lookup_dns_bulk", {
        inputs,
        server: selectedDnsServer,
      });
      setRows(
        results.map((result) => ({
          result,
          selectedIp: result.records[0]?.ip ?? "",
          skipped: false,
          retrying: false,
        })),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  function handleSelectIp(index: number, ip: string) {
    setRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, selectedIp: ip } : row)),
    );
  }

  function handleToggleSkip(index: number) {
    setRows((prev) =>
      prev.map((row, i) =>
        i === index ? { ...row, skipped: !row.skipped } : row,
      ),
    );
  }

  async function handleRetryRow(index: number) {
    const target = rows[index];
    if (!target || target.retrying || loading || applying) return;

    setRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, retrying: true } : row)),
    );

    try {
      const next = await invoke<DnsLookupResult>("lookup_dns_single", {
        input: target.result.input,
        server: selectedDnsServer,
      });
      setRows((prev) =>
        prev.map((row, i) =>
          i === index
            ? {
                result: next,
                selectedIp: next.records[0]?.ip ?? "",
                skipped: false,
                retrying: false,
              }
            : row,
        ),
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setRows((prev) =>
        prev.map((row, i) =>
          i === index
            ? {
                ...row,
                result: { ...row.result, error: message, records: [] },
                retrying: false,
              }
            : row,
        ),
      );
    }
  }

  return (
    <div className="bulk-url-panel">
      <form onSubmit={handleLookupAll} className="modal-form">
        <div className="form-field">
          <label htmlFor="bulk-url-input">URLs or Domains (one per line)</label>
          <textarea
            id="bulk-url-input"
            className="bulk-url-textarea mono"
            rows={4}
            placeholder={"https://example.com/path\napi.example.com\nstaging.local"}
            value={bulkInput}
            onChange={(e) => setBulkInput(e.target.value)}
            autoFocus
          />
        </div>

        <div className="bulk-controls-row">
          <div className="form-field bulk-server-field">
            <label htmlFor="bulk-dns-server-select">DNS Server</label>
            <div className="dns-select-row">
              <select
                id="bulk-dns-server-select"
                value={selectedDnsServer.id}
                onChange={(e) => onDnsServerChange(e.target.value)}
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
                onClick={onOpenDnsManager}
                disabled={loading || applying}
              >
                Manage DNS Servers
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary bulk-lookup-btn"
            disabled={loading || applying}
          >
            {loading ? "Looking up..." : "Lookup All"}
          </button>
        </div>

        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
      </form>

      {rows.length > 0 && (
        <div className="bulk-review-section">
          <div className="bulk-review-summary">
            <span>
              {readyItems.length} ready
              {failedCount > 0 ? ` · ${failedCount} failed` : ""}
            </span>
          </div>

          <div className="bulk-review-list">
            {rows.map((row, index) => {
              const failed = isRowFailed(row.result);
              const label = getRowLabel(row.result);
              const rowClass = [
                "bulk-review-row",
                row.skipped
                  ? "bulk-review-row-skipped"
                  : failed
                    ? "bulk-review-row-failed"
                    : "bulk-review-row-ready",
              ].join(" ");

              return (
                <div key={`${label}-${index}`} className={rowClass}>
                  <div className="bulk-row-main">
                    <span className="mono bulk-row-host">{label}</span>
                    {row.skipped ? (
                      <span className="status-pill status-disabled">
                        Skipped
                      </span>
                    ) : failed ? (
                      <span className="badge badge-conflict">Failed</span>
                    ) : (
                      <span className="status-pill status-active">Ready</span>
                    )}
                  </div>

                  <div className="bulk-row-detail">
                    {failed ? (
                      <div className="bulk-row-error">
                        {row.result.error ??
                          "No IPv4 (A) records found for this hostname."}
                      </div>
                    ) : row.result.records.length === 1 ? (
                      <div className="bulk-row-ip-single">
                        <span className="mono">{row.result.records[0].ip}</span>
                        <span className="lookup-meta">
                          TTL {row.result.records[0].ttl}s
                        </span>
                      </div>
                    ) : (
                      <select
                        className="bulk-ip-select mono"
                        aria-label={`Select IP for ${label}`}
                        value={row.selectedIp}
                        onChange={(e) => handleSelectIp(index, e.target.value)}
                        disabled={applying}
                      >
                        {row.result.records.map((rec) => (
                          <option key={rec.ip} value={rec.ip}>
                            {`${rec.ip} (TTL ${rec.ttl}s)`}
                          </option>
                        ))}
                      </select>
                    )}

                    {failed && (
                      <div className="bulk-row-actions">
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label={`Retry ${label}`}
                          disabled={row.retrying || loading || applying}
                          onClick={() => void handleRetryRow(index)}
                        >
                          {row.retrying ? "..." : "Retry"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label={
                            row.skipped ? `Unskip ${label}` : `Skip ${label}`
                          }
                          disabled={applying}
                          onClick={() => handleToggleSkip(index)}
                        >
                          {row.skipped ? "Unskip" : "Skip"}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="modal-actions">
        <button
          type="button"
          className="btn"
          onClick={onCancel}
          disabled={loading || applying}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={readyItems.length === 0 || loading || applying}
          onClick={() => void onApplyAll(readyItems)}
        >
          {applying
            ? "Applying..."
            : readyItems.length > 0
              ? `Apply All (${readyItems.length})`
              : "Apply All"}
        </button>
      </div>
    </div>
  );
}

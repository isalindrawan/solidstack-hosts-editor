import { useMemo, useRef, useState, type FormEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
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
  const lookupGenRef = useRef(0);

  const anyRetrying = useMemo(() => rows.some((row) => row.retrying), [rows]);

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
    if (loading || applying || anyRetrying) return;

    if (!bulkInput.trim()) {
      setError("Enter at least one URL or domain name.");
      return;
    }

    const gen = ++lookupGenRef.current;
    setLoading(true);
    setError(null);
    try {
      const inputs = bulkInput.split(/\r?\n/);
      const results = await invoke<DnsLookupResult[]>("lookup_dns_bulk", {
        inputs,
        server: selectedDnsServer,
      });
      if (lookupGenRef.current !== gen) return;
      setRows(
        results.map((result) => ({
          result,
          selectedIp: result.records[0]?.ip ?? "",
          skipped: false,
          retrying: false,
        })),
      );
    } catch (err) {
      if (lookupGenRef.current !== gen) return;
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (lookupGenRef.current === gen) {
        setLoading(false);
      }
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

    const gen = lookupGenRef.current;
    setRows((prev) =>
      prev.map((row, i) => (i === index ? { ...row, retrying: true } : row)),
    );

    try {
      const next = await invoke<DnsLookupResult>("lookup_dns_single", {
        input: target.result.input,
        server: selectedDnsServer,
      });
      if (lookupGenRef.current !== gen) return;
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
      if (lookupGenRef.current !== gen) return;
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

  async function handleApplyClick() {
    if (readyItems.length === 0 || loading || applying || anyRetrying) return;
    setError(null);
    try {
      await onApplyAll(readyItems);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="space-y-4">
      <form onSubmit={handleLookupAll} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="bulk-url-input">
            URLs or Domains (one per line)
          </Label>
          <Textarea
            id="bulk-url-input"
            className="font-mono text-xs"
            rows={4}
            placeholder={
              "https://example.com/path\napi.example.com\nstaging.local"
            }
            value={bulkInput}
            onChange={(e) => setBulkInput(e.target.value)}
            autoFocus
          />
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="bulk-dns-server-select">DNS Server</Label>
            <div className="flex items-center gap-2">
              <Select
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
              </Select>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onOpenDnsManager}
                disabled={loading || applying}
              >
                Manage DNS Servers
              </Button>
            </div>
          </div>

          <Button
            type="submit"
            disabled={loading || applying || anyRetrying}
          >
            {loading ? "Looking up..." : "Lookup All"}
          </Button>
        </div>

        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
      </form>

      {rows.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-muted-foreground">
            {readyItems.length} ready
            {failedCount > 0 ? ` · ${failedCount} failed` : ""}
          </div>

          <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
            {rows.map((row, index) => {
              const failed = isRowFailed(row.result);
              const label = getRowLabel(row.result);

              return (
                <div
                  key={`${label}-${index}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-card px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium">{label}</span>
                    {row.skipped ? (
                      <Badge variant="secondary">Skipped</Badge>
                    ) : failed ? (
                      <Badge variant="destructive">Failed</Badge>
                    ) : (
                      <Badge variant="success">Ready</Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {failed ? (
                      <span className="text-destructive">
                        {row.result.error ??
                          "No IPv4 (A) records found for this hostname."}
                      </span>
                    ) : row.result.records.length === 1 ? (
                      <div className="flex items-center gap-2">
                        <span className="font-mono">
                          {row.result.records[0].ip}
                        </span>
                        <span className="text-muted-foreground">
                          TTL {row.result.records[0].ttl}s
                        </span>
                      </div>
                    ) : (
                      <Select
                        className="h-8 w-48 font-mono text-xs"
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
                      </Select>
                    )}

                    {failed && (
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Retry ${label}`}
                          disabled={row.retrying || loading || applying}
                          onClick={() => void handleRetryRow(index)}
                        >
                          {row.retrying ? "..." : "Retry"}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={
                            row.skipped ? `Unskip ${label}` : `Skip ${label}`
                          }
                          disabled={applying}
                          onClick={() => handleToggleSkip(index)}
                        >
                          {row.skipped ? "Unskip" : "Skip"}
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={loading || applying}
        >
          Cancel
        </Button>
        <Button
          type="button"
          disabled={
            readyItems.length === 0 || loading || applying || anyRetrying
          }
          onClick={() => void handleApplyClick()}
        >
          {applying
            ? "Applying..."
            : readyItems.length > 0
              ? `Apply All (${readyItems.length})`
              : "Apply All"}
        </Button>
      </div>
    </div>
  );
}

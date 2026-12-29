import { useState, type FormEvent } from "react";
import type { DnsProtocol, DnsServer } from "./types";

interface DnsServersDialogProps {
  builtinServers: DnsServer[];
  customServers: DnsServer[];
  selectedServerId: string;
  onSelectServer: (serverId: string) => void;
  onSaveCustomServers: (nextCustomServers: DnsServer[]) => Promise<string | null>;
  onClose: () => void;
}

const IPV4_REGEX = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const HOSTNAME_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

function isValidIpv4(value: string): boolean {
  const match = IPV4_REGEX.exec(value);
  if (!match) return false;
  return match.slice(1).every((part) => {
    const n = Number(part);
    return n >= 0 && n <= 255 && String(n) === part;
  });
}

function isValidIpv6(value: string): boolean {
  if (!value.includes(":") || /[^0-9a-fA-F:]/.test(value)) return false;
  const doubleColonParts = value.split("::");
  if (doubleColonParts.length > 2) return false;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
  const right =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(":")
      : [];
  const groups = [...left, ...right];

  if (groups.some((g) => g.length === 0 || g.length > 4)) return false;
  if (doubleColonParts.length === 1) {
    return groups.length === 8;
  }
  return groups.length < 8;
}

function isValidPort(portStr: string): boolean {
  if (!/^\d+$/.test(portStr)) return false;
  const port = Number(portStr);
  return port >= 1 && port <= 65535;
}

function isValidHostname(host: string): boolean {
  const clean = host.endsWith(".") ? host.slice(0, -1) : host;
  if (!clean || clean.length > 253) return false;
  const labels = clean.split(".");
  return labels.every((label) => HOSTNAME_LABEL_REGEX.test(label));
}

export function validateCustomDnsServerInput(
  name: string,
  protocol: DnsProtocol,
  endpoint: string,
): string | null {
  if (!name.trim()) {
    return "Server name is required.";
  }

  const trimmed = endpoint.trim();
  if (!trimmed) {
    return "Server endpoint is required.";
  }

  if (protocol === "doh") {
    if (!/^https:\/\//i.test(trimmed) || trimmed.length <= 8) {
      return "DoH endpoint must be an HTTPS URL starting with https://.";
    }
    if (/\s/.test(trimmed)) {
      return "DoH endpoint cannot contain spaces.";
    }
    const rest = trimmed.slice(8);
    const authority = rest.split(/[/?#]/)[0] ?? "";
    if (!authority || authority.includes("@")) {
      return "DoH endpoint must include a valid host.";
    }
    if (authority.startsWith("[")) {
      const closeIdx = authority.indexOf("]");
      if (closeIdx === -1) {
        return "Malformed IPv6 host in DoH endpoint.";
      }
      const ipv6 = authority.slice(1, closeIdx);
      if (!isValidIpv6(ipv6)) {
        return "Invalid IPv6 host in DoH endpoint.";
      }
      const remainder = authority.slice(closeIdx + 1);
      if (remainder) {
        if (!remainder.startsWith(":") || !isValidPort(remainder.slice(1))) {
          return "Port must be between 1 and 65535.";
        }
      }
      return null;
    }

    const colonIdx = authority.indexOf(":");
    let host = authority;
    if (colonIdx !== -1) {
      host = authority.slice(0, colonIdx);
      const portStr = authority.slice(colonIdx + 1);
      if (!isValidPort(portStr)) {
        return "Port must be between 1 and 65535.";
      }
    }
    if (!host || (!isValidIpv4(host) && !isValidHostname(host))) {
      return `Invalid host '${host}' in DoH endpoint.`;
    }
    return null;
  }

  // UDP/TCP: IPv4, IPv4:port, IPv6, [IPv6], or [IPv6]:port
  if (trimmed.startsWith("[")) {
    const closeIdx = trimmed.indexOf("]");
    if (closeIdx === -1) {
      return "UDP/TCP endpoint must be a valid IPv4 or IPv6 address with optional :port.";
    }
    const ipv6 = trimmed.slice(1, closeIdx);
    if (!isValidIpv6(ipv6)) {
      return "UDP/TCP endpoint must be a valid IPv4 or IPv6 address with optional :port.";
    }
    const remainder = trimmed.slice(closeIdx + 1);
    if (remainder && (!remainder.startsWith(":") || !isValidPort(remainder.slice(1)))) {
      return "Port must be between 1 and 65535.";
    }
    return null;
  }

  if (isValidIpv4(trimmed) || isValidIpv6(trimmed)) {
    return null;
  }

  const colonIdx = trimmed.lastIndexOf(":");
  if (colonIdx !== -1) {
    const host = trimmed.slice(0, colonIdx);
    const portStr = trimmed.slice(colonIdx + 1);
    if (isValidIpv4(host)) {
      return isValidPort(portStr) ? null : "Port must be between 1 and 65535.";
    }
  }

  return "UDP/TCP endpoint must be a valid IPv4 or IPv6 address with optional :port (e.g. 1.1.1.1 or 1.1.1.1:53).";
}

function createCustomServerId(existing: DnsServer[]): string {
  const existingIds = new Set(existing.map((s) => s.id));
  let counter = existing.length + 1;
  let candidate = `custom-dns-${Date.now()}-${counter}`;
  while (existingIds.has(candidate)) {
    counter += 1;
    candidate = `custom-dns-${Date.now()}-${counter}`;
  }
  return candidate;
}

export function DnsServersDialog({
  builtinServers,
  customServers,
  selectedServerId,
  onSelectServer,
  onSaveCustomServers,
  onClose,
}: DnsServersDialogProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [protocol, setProtocol] = useState<DnsProtocol>("doh");
  const [endpoint, setEndpoint] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function resetForm() {
    setEditingId(null);
    setName("");
    setProtocol("doh");
    setEndpoint("");
    setFormError(null);
  }

  function handleStartEdit(server: DnsServer) {
    setEditingId(server.id);
    setName(server.name);
    setProtocol(server.protocol);
    setEndpoint(server.endpoint);
    setFormError(null);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (saving) return;

    const validationError = validateCustomDnsServerInput(name, protocol, endpoint);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const trimmedName = name.trim();
    const trimmedEndpoint = endpoint.trim();
    const nextServers: DnsServer[] = editingId
      ? customServers.map((server) =>
          server.id === editingId
            ? {
                ...server,
                name: trimmedName,
                protocol,
                endpoint: trimmedEndpoint,
                builtin: false,
              }
            : server,
        )
      : [
          ...customServers,
          {
            id: createCustomServerId(customServers),
            name: trimmedName,
            protocol,
            endpoint: trimmedEndpoint,
            builtin: false,
          },
        ];

    setSaving(true);
    setFormError(null);
    try {
      const saveError = await onSaveCustomServers(nextServers);
      if (saveError) {
        setFormError(saveError);
      } else {
        resetForm();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(serverId: string) {
    if (saving) return;
    setSaving(true);
    setFormError(null);
    try {
      const nextServers = customServers.filter((s) => s.id !== serverId);
      const saveError = await onSaveCustomServers(nextServers);
      if (saveError) {
        setFormError(saveError);
      } else if (editingId === serverId) {
        resetForm();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !saving) onClose();
      }}
    >
      <div
        className="modal-dialog modal-dialog-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dns-servers-title"
      >
        <h2 id="dns-servers-title" className="modal-title">
          Manage DNS Servers
        </h2>

        <form onSubmit={(e) => void handleSubmit(e)} className="modal-form dns-form">
          <div className="dns-form-grid">
            <div className="form-field">
              <label htmlFor="custom-dns-name">Server Name</label>
              <input
                id="custom-dns-name"
                type="text"
                placeholder="e.g. NextDNS Personal"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={saving}
              />
            </div>

            <div className="form-field">
              <label htmlFor="custom-dns-protocol">Protocol</label>
              <select
                id="custom-dns-protocol"
                value={protocol}
                onChange={(e) => setProtocol(e.target.value as DnsProtocol)}
                disabled={saving}
              >
                <option value="doh">DNS-over-HTTPS (DoH)</option>
                <option value="udp_tcp">Standard DNS (UDP/TCP)</option>
              </select>
            </div>
          </div>

          <div className="form-field">
            <label htmlFor="custom-dns-endpoint">Endpoint</label>
            <input
              id="custom-dns-endpoint"
              type="text"
              className="mono"
              placeholder={
                protocol === "doh"
                  ? "https://dns.example.com/dns-query"
                  : "1.1.1.1 or 1.1.1.1:53"
              }
              value={endpoint}
              onChange={(e) => setEndpoint(e.target.value)}
              disabled={saving}
            />
          </div>

          {formError && (
            <div className="form-error" role="alert">
              {formError}
            </div>
          )}

          <div className="dns-form-actions">
            {editingId && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={resetForm}
                disabled={saving}
              >
                Cancel Edit
              </button>
            )}
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={saving}
            >
              {editingId ? "Save Changes" : "Add Server"}
            </button>
          </div>
        </form>

        <div className="dns-server-sections">
          <section className="dns-server-section">
            <h3 className="dns-section-title">Custom DNS Servers</h3>
            {customServers.length === 0 ? (
              <p className="dns-empty-note">
                No custom DNS servers configured yet.
              </p>
            ) : (
              <ul className="dns-server-list">
                {customServers.map((server) => (
                  <li key={server.id} className="dns-server-item">
                    <div className="dns-server-info">
                      <div className="dns-server-header">
                        <span className="dns-server-name">{server.name}</span>
                        <span className="badge dns-badge-protocol">
                          {server.protocol === "doh" ? "DoH" : "UDP/TCP"}
                        </span>
                        {server.id === selectedServerId && (
                          <span className="badge badge-system">Selected</span>
                        )}
                      </div>
                      <span className="dns-server-endpoint mono">
                        {server.endpoint}
                      </span>
                    </div>
                    <div className="row-actions">
                      {server.id !== selectedServerId && (
                        <button
                          type="button"
                          className="btn btn-sm"
                          aria-label={`Select ${server.name}`}
                          onClick={() => onSelectServer(server.id)}
                          disabled={saving}
                        >
                          Select
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label={`Edit ${server.name}`}
                        onClick={() => handleStartEdit(server)}
                        disabled={saving}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger"
                        aria-label={`Delete ${server.name}`}
                        onClick={() => void handleDelete(server.id)}
                        disabled={saving}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="dns-server-section">
            <h3 className="dns-section-title">Built-in Presets (Read-only)</h3>
            <ul className="dns-server-list">
              {builtinServers.map((server) => (
                <li key={server.id} className="dns-server-item">
                  <div className="dns-server-info">
                    <div className="dns-server-header">
                      <span className="dns-server-name">{server.name}</span>
                      <span className="badge dns-badge-protocol">
                        {server.protocol === "doh" ? "DoH" : "UDP/TCP"}
                      </span>
                      <span className="badge dns-badge-builtin">Built-in</span>
                      {server.id === selectedServerId && (
                        <span className="badge badge-system">Selected</span>
                      )}
                    </div>
                    <span className="dns-server-endpoint mono">
                      {server.endpoint}
                    </span>
                  </div>
                  {server.id !== selectedServerId && (
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-sm"
                        aria-label={`Select ${server.name}`}
                        onClick={() => onSelectServer(server.id)}
                        disabled={saving}
                      >
                        Select
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="modal-actions">
          <button
            type="button"
            className="btn"
            onClick={onClose}
            disabled={saving}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

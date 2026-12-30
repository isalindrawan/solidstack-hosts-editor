import { useState, type FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { validateCustomDnsServerInput } from "@/helpers/dnsValidation";
import type { DnsProtocol, DnsServer } from "@/types/dnsApi";

interface DnsServersDialogProps {
  builtinServers: DnsServer[];
  customServers: DnsServer[];
  selectedServerId: string;
  onSelectServer: (serverId: string) => void;
  onSaveCustomServers: (
    nextCustomServers: DnsServer[],
  ) => Promise<string | null>;
  onClose: () => void;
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

    const validationError = validateCustomDnsServerInput(
      name,
      protocol,
      endpoint,
    );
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
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Manage DNS Servers</DialogTitle>
          <DialogDescription>
            Configure custom DoH or UDP/TCP DNS resolvers and pick the active
            server.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="space-y-3 rounded-md border bg-muted/20 p-3"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="custom-dns-name">Server Name</Label>
              <Input
                id="custom-dns-name"
                type="text"
                placeholder="e.g. NextDNS Personal"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={saving}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="custom-dns-protocol">Protocol</Label>
              <Select
                id="custom-dns-protocol"
                value={protocol}
                onChange={(e) => setProtocol(e.target.value as DnsProtocol)}
                disabled={saving}
              >
                <option value="doh">DNS-over-HTTPS (DoH)</option>
                <option value="udp_tcp">Standard DNS (UDP/TCP)</option>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="custom-dns-endpoint">Endpoint</Label>
            <Input
              id="custom-dns-endpoint"
              type="text"
              className="font-mono"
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
            <Alert variant="destructive" role="alert">
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}

          <div className="flex justify-end gap-2">
            {editingId && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={resetForm}
                disabled={saving}
              >
                Cancel Edit
              </Button>
            )}
            <Button type="submit" size="sm" disabled={saving}>
              {editingId ? "Save Changes" : "Add Server"}
            </Button>
          </div>
        </form>

        <div className="max-h-72 space-y-4 overflow-y-auto pr-1">
          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Custom DNS Servers
            </h3>
            {customServers.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No custom DNS servers configured yet.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {customServers.map((server) => (
                  <li
                    key={server.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-medium">{server.name}</span>
                        <Badge variant="outline">
                          {server.protocol === "doh" ? "DoH" : "UDP/TCP"}
                        </Badge>
                        {server.id === selectedServerId && (
                          <Badge variant="secondary">Selected</Badge>
                        )}
                      </div>
                      <div className="font-mono text-muted-foreground">
                        {server.endpoint}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {server.id !== selectedServerId && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Select ${server.name}`}
                          onClick={() => onSelectServer(server.id)}
                          disabled={saving}
                        >
                          Select
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`Edit ${server.name}`}
                        onClick={() => handleStartEdit(server)}
                        disabled={saving}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        aria-label={`Delete ${server.name}`}
                        onClick={() => void handleDelete(server.id)}
                        disabled={saving}
                      >
                        Delete
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Built-in Presets (Read-only)
            </h3>
            <ul className="space-y-1.5">
              {builtinServers.map((server) => (
                <li
                  key={server.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium">{server.name}</span>
                      <Badge variant="outline">
                        {server.protocol === "doh" ? "DoH" : "UDP/TCP"}
                      </Badge>
                      <Badge variant="secondary">Built-in</Badge>
                      {server.id === selectedServerId && (
                        <Badge variant="default">Selected</Badge>
                      )}
                    </div>
                    <div className="font-mono text-muted-foreground">
                      {server.endpoint}
                    </div>
                  </div>
                  {server.id !== selectedServerId && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      aria-label={`Select ${server.name}`}
                      onClick={() => onSelectServer(server.id)}
                      disabled={saving}
                    >
                      Select
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={saving}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

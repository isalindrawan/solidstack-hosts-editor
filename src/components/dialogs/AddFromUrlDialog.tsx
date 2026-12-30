import type { FormEvent } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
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
import { BulkUrlPanel } from "@/components/dialogs/BulkUrlPanel";
import type { DnsServer } from "@/types/dnsApi";
import type { BulkReadyEntry } from "@/types/editorState";

export interface AddFromUrlDialogProps {
  mode: "single" | "bulk";
  urlInput: string;
  lookupLoading: boolean;
  bulkApplying: boolean;
  lookupError: string | null;
  selectedDnsServer: DnsServer;
  dohServers: DnsServer[];
  udpServers: DnsServer[];
  customDnsServers: DnsServer[];
  onModeChange: (mode: "single" | "bulk") => void;
  onUrlInputChange: (value: string) => void;
  onDnsServerChange: (serverId: string) => void;
  onOpenDnsManager: () => void;
  onSingleSubmit: (e: FormEvent) => void;
  onApplyBulkEntries: (items: BulkReadyEntry[]) => Promise<void>;
  onClose: () => void;
}

export function AddFromUrlDialog({
  mode,
  urlInput,
  lookupLoading,
  bulkApplying,
  lookupError,
  selectedDnsServer,
  dohServers,
  udpServers,
  customDnsServers,
  onModeChange,
  onUrlInputChange,
  onDnsServerChange,
  onOpenDnsManager,
  onSingleSubmit,
  onApplyBulkEntries,
  onClose,
}: AddFromUrlDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && !bulkApplying && onClose()}>
      <DialogContent className={mode === "bulk" ? "max-w-3xl" : "max-w-lg"}>
        <DialogHeader>
          <div className="flex items-center justify-between gap-3 pr-6">
            <DialogTitle>Add from URL</DialogTitle>
            <div
              className="inline-flex rounded-md border bg-muted p-0.5"
              role="group"
              aria-label="Add from URL mode"
            >
              <Button
                type="button"
                size="sm"
                variant={mode === "single" ? "default" : "ghost"}
                aria-pressed={mode === "single"}
                onClick={() => onModeChange("single")}
                disabled={lookupLoading || bulkApplying}
              >
                Single
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === "bulk" ? "default" : "ghost"}
                aria-pressed={mode === "bulk"}
                onClick={() => onModeChange("bulk")}
                disabled={lookupLoading || bulkApplying}
              >
                Bulk
              </Button>
            </div>
          </div>
          <DialogDescription>
            Resolve IPv4 addresses via DNS and upsert them into your hosts file.
          </DialogDescription>
        </DialogHeader>

        {mode === "single" ? (
          <form onSubmit={onSingleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="url-lookup-input">URL or Domain</Label>
              <Input
                id="url-lookup-input"
                type="text"
                className="font-mono"
                placeholder="https://example.com/path or example.com"
                value={urlInput}
                onChange={(e) => onUrlInputChange(e.target.value)}
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="dns-server-select">DNS Server</Label>
              <div className="flex items-center gap-2">
                <Select
                  id="dns-server-select"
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
                  disabled={lookupLoading}
                >
                  Manage DNS Servers
                </Button>
              </div>
            </div>

            {lookupError && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{lookupError}</AlertDescription>
              </Alert>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={onClose}
                disabled={lookupLoading}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={lookupLoading}>
                {lookupLoading ? "Looking up..." : "Lookup"}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <BulkUrlPanel
            selectedDnsServer={selectedDnsServer}
            dohServers={dohServers}
            udpServers={udpServers}
            customDnsServers={customDnsServers}
            onDnsServerChange={onDnsServerChange}
            onOpenDnsManager={onOpenDnsManager}
            onApplyAll={onApplyBulkEntries}
            onCancel={onClose}
            applying={bulkApplying}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

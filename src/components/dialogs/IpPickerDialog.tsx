import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { DnsARecord } from "@/types/dnsApi";

export interface IpPickerDialogProps {
  hostname: string;
  serverName: string;
  records: DnsARecord[];
  onPickIp: (record: DnsARecord) => void;
  onClose: () => void;
}

export function IpPickerDialog({
  hostname,
  serverName,
  records,
  onPickIp,
  onClose,
}: IpPickerDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Select IP Address</DialogTitle>
          <DialogDescription>
            Multiple IPv4 records returned for{" "}
            <strong className="font-mono">{hostname}</strong> via {serverName}.
          </DialogDescription>
        </DialogHeader>

        <ul className="divide-y rounded-md border">
          {records.map((record) => (
            <li
              key={record.ip}
              className="flex items-center justify-between gap-3 px-3 py-2"
            >
              <div>
                <div className="font-mono text-sm font-medium">{record.ip}</div>
                <div className="text-xs text-muted-foreground">
                  TTL {record.ttl}s
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onPickIp(record)}
              >
                Select
              </Button>
            </li>
          ))}
        </ul>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" onClick={() => onPickIp(records[0])}>
            Use First IP
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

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

export interface AddEntryDialogProps {
  ip: string;
  hostname: string;
  comment: string;
  error: string | null;
  submitting: boolean;
  onIpChange: (value: string) => void;
  onHostnameChange: (value: string) => void;
  onCommentChange: (value: string) => void;
  onSubmit: (e: FormEvent) => void;
  onClose: () => void;
}

export function AddEntryDialog({
  ip,
  hostname,
  comment,
  error,
  submitting,
  onIpChange,
  onHostnameChange,
  onCommentChange,
  onSubmit,
  onClose,
}: AddEntryDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add Host Entry</DialogTitle>
          <DialogDescription>
            Add a new IP-to-hostname mapping or update an existing hostname.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="add-ip">IP Address</Label>
            <Input
              id="add-ip"
              type="text"
              className="font-mono"
              placeholder="127.0.0.1"
              value={ip}
              onChange={(e) => onIpChange(e.target.value)}
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="add-hostname">Hostname</Label>
            <Input
              id="add-hostname"
              type="text"
              className="font-mono"
              placeholder="example.local"
              value={hostname}
              onChange={(e) => onHostnameChange(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="add-comment">Comment (optional)</Label>
            <Input
              id="add-comment"
              type="text"
              placeholder="Optional inline comment"
              value={comment}
              onChange={(e) => onCommentChange(e.target.value)}
            />
          </div>

          {error && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

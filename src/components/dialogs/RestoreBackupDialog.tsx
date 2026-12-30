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
import { cn } from "@/lib/utils";
import type { BackupContent, BackupEntry } from "@/types/backupApi";

export interface RestoreBackupDialogProps {
  backups: BackupEntry[];
  loadingBackups: boolean;
  selectedBackupId: string | null;
  backupPreview: BackupContent | null;
  loadingPreview: boolean;
  restoringBackup: boolean;
  restoreError: string | null;
  onSelectBackup: (backupId: string) => void;
  onConfirmRestore: () => void;
  onClose: () => void;
}

export function RestoreBackupDialog({
  backups,
  loadingBackups,
  selectedBackupId,
  backupPreview,
  loadingPreview,
  restoringBackup,
  restoreError,
  onSelectBackup,
  onConfirmRestore,
  onClose,
}: RestoreBackupDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && !restoringBackup && onClose()}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>Restore Backup</DialogTitle>
          <DialogDescription>
            Select a snapshot to preview and restore to disk.
          </DialogDescription>
        </DialogHeader>

        {restoreError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{restoreError}</AlertDescription>
          </Alert>
        )}

        {loadingBackups ? (
          <div className="py-6 text-sm text-muted-foreground" role="status">
            Loading backups...
          </div>
        ) : backups.length === 0 ? (
          <div className="py-6 text-sm text-muted-foreground">
            No backups available yet. Backups are created automatically when you
            save changes or manually via Backup Now.
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-[280px_1fr]">
            <div
              className="max-h-[360px] space-y-1.5 overflow-y-auto pr-1"
              role="list"
            >
              {backups.map((backup) => (
                <button
                  key={backup.id}
                  type="button"
                  className={cn(
                    "flex w-full flex-col items-start rounded-md border px-3 py-2 text-left text-xs transition-colors cursor-pointer",
                    selectedBackupId === backup.id
                      ? "border-primary bg-primary/10"
                      : "hover:bg-muted/60",
                  )}
                  onClick={() => onSelectBackup(backup.id)}
                >
                  <span className="font-mono font-medium">
                    {backup.createdAt || backup.filename}
                  </span>
                  <span className="mt-0.5 text-muted-foreground">
                    {backup.sizeBytes} bytes
                    {backup.sourcePath ? ` · ${backup.sourcePath}` : ""}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex max-h-[360px] flex-col overflow-hidden rounded-md border bg-muted/20">
              <div className="border-b bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground">
                Preview
              </div>
              {loadingPreview ? (
                <div className="p-3 text-xs text-muted-foreground">
                  Loading preview...
                </div>
              ) : backupPreview ? (
                <pre className="flex-1 overflow-auto p-3 font-mono text-xs whitespace-pre-wrap">
                  {backupPreview.rawText}
                </pre>
              ) : (
                <div className="p-3 text-xs text-muted-foreground">
                  Select a backup to preview its contents.
                </div>
              )}
            </div>
          </div>
        )}

        <DialogFooter>
          <Button
            variant="outline"
            onClick={onClose}
            disabled={restoringBackup}
          >
            Cancel
          </Button>
          <Button
            onClick={onConfirmRestore}
            disabled={!selectedBackupId || restoringBackup || loadingBackups}
          >
            Restore
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

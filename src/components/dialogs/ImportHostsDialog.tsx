import { AlertTriangle, FileDown, Replace } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ImportHostsPreview } from "@/types/hostsApi";

export interface ImportHostsDialogProps {
  preview: ImportHostsPreview;
  onMerge: () => void;
  onReplace: () => void;
  onClose: () => void;
}

export function ImportHostsDialog({
  preview,
  onMerge,
  onReplace,
  onClose,
}: ImportHostsDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Import Hosts File</DialogTitle>
          <DialogDescription>
            Found{" "}
            <strong>
              {preview.entryCount}{" "}
              {preview.entryCount === 1 ? "entry" : "entries"}
            </strong>{" "}
            in <span className="font-mono text-xs">{preview.path}</span>. Choose
            how to import into the current editor (changes are not saved to disk
            until you click Save).
          </DialogDescription>
        </DialogHeader>

        {preview.errors.length > 0 && (
          <Alert variant="warning">
            <div className="space-y-1">
              <AlertTitle className="flex items-center gap-1.5 text-xs">
                <AlertTriangle className="h-3.5 w-3.5" />
                Skipped {preview.errors.length} malformed{" "}
                {preview.errors.length === 1 ? "line" : "lines"}
              </AlertTitle>
              <AlertDescription className="max-h-28 overflow-y-auto text-xs">
                <ul className="list-disc space-y-0.5 pl-4">
                  {preview.errors.map((err, idx) => (
                    <li key={`import-err-${err.line}-${idx}`}>
                      Line {err.line}: {err.message}
                    </li>
                  ))}
                </ul>
              </AlertDescription>
            </div>
          </Alert>
        )}

        <DialogFooter className="sm:justify-between">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <div className="flex items-center gap-2">
            <Button variant="destructive" onClick={onReplace}>
              <Replace className="h-4 w-4" />
              <span>Replace</span>
            </Button>
            <Button onClick={onMerge}>
              <FileDown className="h-4 w-4" />
              <span>Merge (Append)</span>
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

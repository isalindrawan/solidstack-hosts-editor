import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink, Info } from "lucide-react";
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
import { Separator } from "@/components/ui/separator";
import pkg from "../../../package.json";

const GITHUB_URL = "https://github.com/isalindrawan";

export interface AboutDialogProps {
  onClose: () => void;
}

export function AboutDialog({ onClose }: AboutDialogProps) {
  async function handleOpenGithub() {
    try {
      await openUrl(GITHUB_URL);
    } catch {
      window.open(GITHUB_URL, "_blank", "noopener,noreferrer");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Info className="h-5 w-5 text-primary" />
            <DialogTitle>About SolidStack Host Editor</DialogTitle>
          </div>
          <DialogDescription>
            Fast, safe desktop utility for managing your Windows hosts file.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 py-1 text-sm">
          <div className="flex items-center justify-between rounded-md border bg-muted/30 px-3 py-2">
            <span className="font-semibold">SolidStack Host Editor</span>
            <Badge variant="secondary" className="font-mono">
              v{pkg.version}
            </Badge>
          </div>

          <Separator />

          <dl className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">Developer</dt>
              <dd className="font-medium">Faisal Indrawan</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">GitHub</dt>
              <dd>
                <button
                  type="button"
                  onClick={() => void handleOpenGithub()}
                  className="inline-flex cursor-pointer items-center gap-1 font-mono text-primary underline-offset-4 hover:underline"
                >
                  <span>github.com/isalindrawan</span>
                  <ExternalLink className="h-3 w-3" />
                </button>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-muted-foreground">License</dt>
              <dd className="font-medium">Open Source (MIT)</dd>
            </div>
          </dl>
        </div>

        <DialogFooter>
          <Button type="button" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

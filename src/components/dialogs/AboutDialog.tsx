import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink } from "lucide-react";
import appIcon from "@/assets/appIcon.png";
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
import pkg from "../../../package.json";

const GITHUB_URL = "https://github.com/isalindrawan";

export interface AboutDialogProps {
  onClose: () => void;
}

/**
 * Renders the application About dialog with centered branding, feature summary,
 * and a compact metadata card for developer, repository, and license details.
 */
export function AboutDialog({ onClose }: AboutDialogProps) {
  /** Opens the developer GitHub profile via Tauri opener, falling back to window.open. */
  async function handleOpenGithub() {
    try {
      await openUrl(GITHUB_URL);
    } catch {
      window.open(GITHUB_URL, "_blank", "noopener,noreferrer");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader className="items-center space-y-2 pt-2 text-center sm:text-center">
          <img
            src={appIcon}
            alt="SolidStack Hosts Editor icon"
            width={64}
            height={64}
            className="h-16 w-16 select-none rounded-2xl shadow-sm"
          />
          <div className="flex flex-col items-center gap-1.5 pt-1">
            <DialogTitle className="text-lg font-semibold tracking-tight">
              SolidStack Hosts Editor
            </DialogTitle>
            <Badge variant="secondary" className="font-mono text-[11px]">
              v{pkg.version}
            </Badge>
          </div>
          <DialogDescription className="text-center text-xs leading-relaxed">
            Manage your Windows hosts file with built-in DNS-over-HTTPS lookup,
            duplicate and conflict cleanup, automatic backups, and one-click DNS
            flushing.
          </DialogDescription>
        </DialogHeader>

        <dl className="divide-y divide-border/60 rounded-lg border bg-muted/30 text-xs">
          <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
            <dt className="text-muted-foreground">Developer</dt>
            <dd className="font-medium">Faisal Indrawan</dd>
          </div>
          <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
            <dt className="text-muted-foreground">GitHub</dt>
            <dd>
              <button
                type="button"
                onClick={() => void handleOpenGithub()}
                className="inline-flex cursor-pointer items-center gap-1 rounded-sm font-mono text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <span>github.com/isalindrawan</span>
                <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
              </button>
            </dd>
          </div>
          <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
            <dt className="text-muted-foreground">License</dt>
            <dd className="font-medium">Open Source (MIT)</dd>
          </div>
        </dl>

        <DialogFooter>
          <Button type="button" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

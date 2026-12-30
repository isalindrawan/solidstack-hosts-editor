import { useState } from "react";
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
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { getPaginationItems } from "@/components/ui/pagination-utils";
import type {
  DuplicateRemovalReason,
  DuplicatesPreview,
} from "@/types/hostsApi";

const PAGE_SIZE = 50;

function formatReason(reason: DuplicateRemovalReason): string {
  return reason === "exact_duplicate" ? "Exact duplicate" : "Disabled shadow";
}

export interface RemoveDuplicatesDialogProps {
  preview: DuplicatesPreview;
  onConfirm: () => void;
  onClose: () => void;
}

export function RemoveDuplicatesDialog({
  preview,
  onConfirm,
  onClose,
}: RemoveDuplicatesDialogProps) {
  const [page, setPage] = useState(0);
  const totalPages = Math.max(1, Math.ceil(preview.groups.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visibleGroups =
    preview.groups.length <= PAGE_SIZE
      ? preview.groups
      : preview.groups.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Remove Duplicates</DialogTitle>
          <DialogDescription>
            Removing{" "}
            <strong>
              {preview.totalRemoved}{" "}
              {preview.totalRemoved === 1 ? "entry" : "entries"}
            </strong>{" "}
            across {preview.groups.length}{" "}
            {preview.groups.length === 1 ? "IP+hostname pair" : "IP+hostname pairs"}.
            Conflicting IPs are left untouched.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
          {visibleGroups.map((group) => (
            <section
              key={`${group.ip}:${group.hostname}`}
              className="rounded-md border bg-card p-3"
            >
              <div className="mb-2 flex items-center justify-between gap-2 text-xs">
                <span className="font-mono font-semibold">
                  {group.ip} · {group.hostname}
                </span>
                <span className="text-muted-foreground">
                  {group.removed.length} to remove
                </span>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-2 rounded bg-emerald-500/10 px-2.5 py-1.5">
                  <Badge variant="success">Keep</Badge>
                  <Badge variant={group.survivor.enabled ? "secondary" : "outline"}>
                    {group.survivor.enabled ? "Active" : "Disabled"}
                  </Badge>
                  <span className="font-mono">{group.survivor.ip}</span>
                  <span className="font-mono">{group.survivor.hostname}</span>
                  {group.survivor.comment && (
                    <span className="text-muted-foreground">
                      # {group.survivor.comment}
                    </span>
                  )}
                </div>

                {group.removed.map((item) => (
                  <div
                    key={item.entry.id}
                    className="flex flex-wrap items-center gap-2 rounded bg-destructive/10 px-2.5 py-1.5"
                  >
                    <Badge variant="destructive">
                      {formatReason(item.reason)}
                    </Badge>
                    <Badge variant={item.entry.enabled ? "secondary" : "outline"}>
                      {item.entry.enabled ? "Active" : "Disabled"}
                    </Badge>
                    <span className="font-mono">{item.entry.ip}</span>
                    <span className="font-mono">{item.entry.hostname}</span>
                    {item.entry.comment && (
                      <span className="text-muted-foreground">
                        # {item.entry.comment}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
            <span className="text-muted-foreground">
              Showing {safePage * PAGE_SIZE + 1}–
              {Math.min((safePage + 1) * PAGE_SIZE, preview.groups.length)} of{" "}
              {preview.groups.length} groups
            </span>
            <Pagination aria-label="Duplicate preview pagination">
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious
                    disabled={safePage === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                  />
                </PaginationItem>
                {getPaginationItems(safePage, totalPages).map((item, idx) =>
                  item === "ellipsis" ? (
                    <PaginationItem key={`ellipsis-${idx}`}>
                      <PaginationEllipsis />
                    </PaginationItem>
                  ) : (
                    <PaginationItem key={item}>
                      <PaginationLink
                        isActive={item === safePage}
                        onClick={() => setPage(item)}
                      >
                        {item + 1}
                      </PaginationLink>
                    </PaginationItem>
                  ),
                )}
                <PaginationItem>
                  <PaginationNext
                    disabled={safePage >= totalPages - 1}
                    onClick={() =>
                      setPage((p) => Math.min(totalPages - 1, p + 1))
                    }
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          </div>
        )}

        <Alert variant="default" className="py-2 text-xs">
          <AlertDescription>
            This change can be undone in one step with Undo (Ctrl+Z).
          </AlertDescription>
        </Alert>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={onConfirm}>
            Remove {preview.totalRemoved}{" "}
            {preview.totalRemoved === 1 ? "Entry" : "Entries"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

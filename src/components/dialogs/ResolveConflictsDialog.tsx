import { useMemo, useState } from "react";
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
import { Label } from "@/components/ui/label";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import type {
  ConflictResolutionChoice,
  ConflictsPreview,
} from "@/types/hostsApi";

const PAGE_SIZE = 50;
const SKIP_VALUE = "__skip__";

export interface ResolveConflictsDialogProps {
  preview: ConflictsPreview;
  onResolve: (choices: ConflictResolutionChoice[]) => void;
  onClose: () => void;
}

export function ResolveConflictsDialog({
  preview,
  onResolve,
  onClose,
}: ResolveConflictsDialogProps) {
  const [page, setPage] = useState(0);
  const [selections, setSelections] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const group of preview.groups) {
      initial[group.groupKey] = group.defaultCanonicalIp;
    }
    return initial;
  });

  const totalPages = Math.max(1, Math.ceil(preview.groups.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const visibleGroups =
    preview.groups.length <= PAGE_SIZE
      ? preview.groups
      : preview.groups.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const liveRemovalCount = useMemo(() => {
    let removed = 0;
    for (const group of preview.groups) {
      const selected = selections[group.groupKey] ?? group.defaultCanonicalIp;
      if (selected === SKIP_VALUE) continue;
      const totalEntries = group.options.reduce(
        (acc, opt) => acc + opt.entryIds.length,
        0,
      );
      if (totalEntries > 1) {
        removed += totalEntries - 1;
      }
    }
    return removed;
  }, [preview.groups, selections]);

  function handleApply() {
    const choices: ConflictResolutionChoice[] = preview.groups.map((group) => {
      const selected = selections[group.groupKey] ?? group.defaultCanonicalIp;
      return {
        groupKey: group.groupKey,
        chosenCanonicalIp: selected === SKIP_VALUE ? null : selected,
      };
    });
    onResolve(choices);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Resolve Conflicts</DialogTitle>
          <DialogDescription>
            Choose which IP address to keep for each conflicting hostname (
            {preview.groups.length}{" "}
            {preview.groups.length === 1 ? "conflict group" : "conflict groups"}
            ), or choose <strong>Skip / Keep all</strong> to leave a group
            untouched.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
          {visibleGroups.map((group) => {
            const selected =
              selections[group.groupKey] ?? group.defaultCanonicalIp;
            return (
              <section
                key={group.groupKey}
                className="rounded-md border bg-card p-3"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold">
                      {group.hostname}
                    </span>
                    <Badge variant="outline" className="uppercase">
                      {group.ipFamily}
                    </Badge>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {group.options.length} competing IPs
                  </span>
                </div>

                <RadioGroup
                  value={selected}
                  onValueChange={(value) =>
                    setSelections((prev) => ({
                      ...prev,
                      [group.groupKey]: value,
                    }))
                  }
                >
                  {group.options.map((opt) => {
                    const radioId = `conflict-${group.groupKey}-${opt.canonicalIp}`;
                    return (
                      <div
                        key={opt.canonicalIp}
                        className="flex items-center gap-2.5 rounded border border-transparent px-2 py-1.5 hover:bg-muted/50"
                      >
                        <RadioGroupItem value={opt.canonicalIp} id={radioId} />
                        <Label
                          htmlFor={radioId}
                          className="flex flex-1 cursor-pointer flex-wrap items-center gap-2 font-normal"
                        >
                          <span className="font-mono font-medium">
                            {opt.representative.ip}
                          </span>
                          <Badge
                            variant={
                              opt.representative.enabled
                                ? "success"
                                : "secondary"
                            }
                          >
                            {opt.representative.enabled ? "Active" : "Disabled"}
                          </Badge>
                          {opt.entryIds.length > 1 && (
                            <Badge variant="outline">
                              {opt.entryIds.length} entries
                            </Badge>
                          )}
                          {opt.representative.comment && (
                            <span className="text-xs text-muted-foreground">
                              # {opt.representative.comment}
                            </span>
                          )}
                        </Label>
                      </div>
                    );
                  })}

                  <div className="flex items-center gap-2.5 rounded border border-dashed px-2 py-1.5 hover:bg-muted/50">
                    <RadioGroupItem
                      value={SKIP_VALUE}
                      id={`conflict-${group.groupKey}-skip`}
                    />
                    <Label
                      htmlFor={`conflict-${group.groupKey}-skip`}
                      className="cursor-pointer text-xs font-normal text-muted-foreground"
                    >
                      Skip / Keep all
                    </Label>
                  </div>
                </RadioGroup>
              </section>
            );
          })}
        </div>

        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
            <span className="text-muted-foreground">
              Showing {safePage * PAGE_SIZE + 1}–
              {Math.min((safePage + 1) * PAGE_SIZE, preview.groups.length)} of{" "}
              {preview.groups.length} groups
            </span>
            <Pagination aria-label="Conflict preview pagination">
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

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleApply} disabled={liveRemovalCount === 0}>
            Resolve Conflicts (Remove {liveRemovalCount})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

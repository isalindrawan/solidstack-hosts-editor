import type { KeyboardEvent } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type {
  EntryIssueFlags,
  FilterCounts,
  QuickFilter,
  SortColumn,
  SortState,
} from "@/entryFilters";
import type { HostEntry, LookupMetadata, ValidationError } from "@/types";

export interface EditDraft {
  id: string;
  ip: string;
  hostname: string;
  comment: string;
}

export interface HostsTableProps {
  entries: HostEntry[];
  visibleEntries: HostEntry[];
  pagedEntries: HostEntry[];
  pageSize: number;
  safePage: number;
  totalPages: number;
  searchQuery: string;
  activeFilter: QuickFilter;
  sortState: SortState;
  filterCounts: FilterCounts;
  issueFlagsByEntryId: Map<string, EntryIssueFlags>;
  activeSelectedIds: Set<string>;
  allVisibleSelected: boolean;
  someVisibleSelected: boolean;
  editDraft: EditDraft | null;
  errorsByEntryId: Map<string, ValidationError[]>;
  lookupMetaByEntryId: Record<string, LookupMetadata>;
  selectedDnsServerName: string;
  relookupEntryId: string | null;
  onSearchChange: (q: string) => void;
  onFilterChange: (filter: QuickFilter) => void;
  onSortChange: (column: SortColumn) => void;
  onPageChange: (page: number) => void;
  onToggleSelectAllVisible: () => void;
  onToggleRowSelect: (id: string) => void;
  onClearSelection: () => void;
  onBulkSetEnabled: (enabled: boolean) => void;
  onBulkDelete: () => void;
  onToggleEntry: (id: string) => void;
  onStartEdit: (entry: HostEntry) => void;
  onEditDraftChange: (draft: EditDraft) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onDeleteEntry: (id: string) => void;
  onRelookupRow: (entry: HostEntry) => void;
}

function getLookupMetaKey(id: string, ip: string, hostname: string): string {
  return `${id}:${ip}:${hostname}`;
}

export function HostsTable({
  entries,
  visibleEntries,
  pagedEntries,
  pageSize,
  safePage,
  totalPages,
  searchQuery,
  activeFilter,
  sortState,
  filterCounts,
  issueFlagsByEntryId,
  activeSelectedIds,
  allVisibleSelected,
  someVisibleSelected,
  editDraft,
  errorsByEntryId,
  lookupMetaByEntryId,
  selectedDnsServerName,
  relookupEntryId,
  onSearchChange,
  onFilterChange,
  onSortChange,
  onPageChange,
  onToggleSelectAllVisible,
  onToggleRowSelect,
  onClearSelection,
  onBulkSetEnabled,
  onBulkDelete,
  onToggleEntry,
  onStartEdit,
  onEditDraftChange,
  onSaveEdit,
  onCancelEdit,
  onDeleteEntry,
  onRelookupRow,
}: HostsTableProps) {
  function handleEditKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      onSaveEdit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onCancelEdit();
    }
  }

  if (entries.length === 0) {
    return (
      <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
        No host entries found in this hosts file.
      </div>
    );
  }

  const filterChips = [
    { id: "all", label: "All", count: filterCounts.all },
    { id: "active", label: "Active", count: filterCounts.active },
    { id: "disabled", label: "Disabled", count: filterCounts.disabled },
    { id: "duplicates", label: "Duplicates", count: filterCounts.duplicates },
    { id: "conflicts", label: "Conflicts", count: filterCounts.conflicts },
  ] as const;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[240px] flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            type="search"
            className="pl-8"
            aria-label="Search entries"
            placeholder="Search IP, hostname, or comment..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
          />
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Quick filters"
        >
          {filterChips.map((chip) => (
            <Button
              key={chip.id}
              type="button"
              size="sm"
              variant={activeFilter === chip.id ? "default" : "outline"}
              aria-pressed={activeFilter === chip.id}
              onClick={() => onFilterChange(chip.id)}
            >
              {`${chip.label} (${chip.count})`}
            </Button>
          ))}
        </div>
      </div>

      {activeSelectedIds.size > 0 && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs"
          role="region"
          aria-label="Bulk actions"
        >
          <span className="font-medium">
            {activeSelectedIds.size} selected
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onBulkSetEnabled(true)}
            >
              Enable
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onBulkSetEnabled(false)}
            >
              Disable
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={onBulkDelete}
            >
              Delete
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onClearSelection}
            >
              Clear
            </Button>
          </div>
        </div>
      )}

      {visibleEntries.length === 0 ? (
        <div className="rounded-lg border bg-card p-8 text-center text-sm text-muted-foreground">
          No host entries match the current search or filter.
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card shadow-xs">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label="Select all visible entries"
                    checked={
                      allVisibleSelected
                        ? true
                        : someVisibleSelected
                          ? "indeterminate"
                          : false
                    }
                    onCheckedChange={onToggleSelectAllVisible}
                  />
                </TableHead>
                <TableHead
                  className="w-28"
                  aria-sort={
                    sortState?.column === "status"
                      ? sortState.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                >
                  <button
                    type="button"
                    aria-label="Sort by Status"
                    onClick={() => onSortChange("status")}
                    className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground"
                  >
                    <span>Status</span>
                    {sortState?.column === "status" ? (
                      sortState.direction === "asc" ? (
                        <ArrowUp className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowDown className="h-3.5 w-3.5" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                    )}
                  </button>
                </TableHead>
                <TableHead
                  className="w-48"
                  aria-sort={
                    sortState?.column === "ip"
                      ? sortState.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                >
                  <button
                    type="button"
                    aria-label="Sort by IP Address"
                    onClick={() => onSortChange("ip")}
                    className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground"
                  >
                    <span>IP Address</span>
                    {sortState?.column === "ip" ? (
                      sortState.direction === "asc" ? (
                        <ArrowUp className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowDown className="h-3.5 w-3.5" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                    )}
                  </button>
                </TableHead>
                <TableHead
                  aria-sort={
                    sortState?.column === "hostname"
                      ? sortState.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                >
                  <button
                    type="button"
                    aria-label="Sort by Hostname"
                    onClick={() => onSortChange("hostname")}
                    className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground"
                  >
                    <span>Hostname</span>
                    {sortState?.column === "hostname" ? (
                      sortState.direction === "asc" ? (
                        <ArrowUp className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowDown className="h-3.5 w-3.5" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                    )}
                  </button>
                </TableHead>
                <TableHead
                  aria-sort={
                    sortState?.column === "comment"
                      ? sortState.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                >
                  <button
                    type="button"
                    aria-label="Sort by Comment"
                    onClick={() => onSortChange("comment")}
                    className="inline-flex cursor-pointer items-center gap-1 hover:text-foreground"
                  >
                    <span>Comment</span>
                    {sortState?.column === "comment" ? (
                      sortState.direction === "asc" ? (
                        <ArrowUp className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowDown className="h-3.5 w-3.5" />
                      )
                    ) : (
                      <ArrowUpDown className="h-3.5 w-3.5 opacity-50" />
                    )}
                  </button>
                </TableHead>
                <TableHead className="w-56 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagedEntries.map((entry) => {
                const isEditing = editDraft?.id === entry.id;
                const isSelected = activeSelectedIds.has(entry.id);
                const flags = issueFlagsByEntryId.get(entry.id);
                const rowErrors = errorsByEntryId.get(entry.id) ?? [];
                const ipError = rowErrors.find((e) => e.field === "ip");
                const hostnameError = rowErrors.find(
                  (e) => e.field === "hostname",
                );
                const commentError = rowErrors.find(
                  (e) => e.field === "comment",
                );
                const lookupMeta =
                  lookupMetaByEntryId[
                    getLookupMetaKey(entry.id, entry.ip, entry.hostname)
                  ];

                return (
                  <TableRow
                    key={entry.id}
                    data-state={isSelected ? "selected" : undefined}
                    aria-invalid={rowErrors.length > 0 ? "true" : undefined}
                    className={cn(
                      !entry.enabled && "opacity-65",
                      rowErrors.length > 0 && "bg-destructive/5",
                    )}
                  >
                    <TableCell>
                      <Checkbox
                        aria-label={`Select ${entry.hostname}`}
                        checked={isSelected}
                        onCheckedChange={() => onToggleRowSelect(entry.id)}
                      />
                    </TableCell>
                    <TableCell>
                      <button
                        type="button"
                        aria-label={`Toggle ${entry.hostname}`}
                        aria-pressed={entry.enabled}
                        title={
                          entry.enabled
                            ? "Click to disable"
                            : "Click to enable"
                        }
                        onClick={() => onToggleEntry(entry.id)}
                        className="cursor-pointer"
                      >
                        <Badge
                          variant={entry.enabled ? "success" : "secondary"}
                        >
                          {entry.enabled ? "Active" : "Disabled"}
                        </Badge>
                      </button>
                    </TableCell>

                    {isEditing && editDraft ? (
                      <>
                        <TableCell>
                          <Input
                            type="text"
                            className="h-8 font-mono text-xs"
                            aria-label="Edit IP address"
                            value={editDraft.ip}
                            onChange={(e) =>
                              onEditDraftChange({
                                ...editDraft,
                                ip: e.target.value,
                              })
                            }
                            onKeyDown={handleEditKeyDown}
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="text"
                            className="h-8 font-mono text-xs"
                            aria-label="Edit hostname"
                            value={editDraft.hostname}
                            onChange={(e) =>
                              onEditDraftChange({
                                ...editDraft,
                                hostname: e.target.value,
                              })
                            }
                            onKeyDown={handleEditKeyDown}
                          />
                        </TableCell>
                        <TableCell>
                          <Input
                            type="text"
                            className="h-8 text-xs"
                            aria-label="Edit comment"
                            value={editDraft.comment}
                            onChange={(e) =>
                              onEditDraftChange({
                                ...editDraft,
                                comment: e.target.value,
                              })
                            }
                            onKeyDown={handleEditKeyDown}
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              aria-label="Save changes"
                              onClick={onSaveEdit}
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>Save</span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label="Cancel edit"
                              onClick={onCancelEdit}
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Cancel</span>
                            </Button>
                          </div>
                        </TableCell>
                      </>
                    ) : (
                      <>
                        <TableCell className="font-mono text-xs">
                          <div>{entry.ip}</div>
                          {lookupMeta && (
                            <div className="text-[11px] text-muted-foreground">
                              TTL {lookupMeta.ttl}s · {lookupMeta.serverName}
                            </div>
                          )}
                          {ipError && (
                            <div className="text-xs text-destructive">
                              {ipError.message}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span>{entry.hostname}</span>
                            {flags?.duplicate && (
                              <Badge variant="warning">Duplicate</Badge>
                            )}
                            {flags?.conflict && (
                              <Badge variant="destructive">Conflict</Badge>
                            )}
                          </div>
                          {hostnameError && (
                            <div className="text-xs text-destructive">
                              {hostnameError.message}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {entry.comment ? (
                            entry.comment
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                          {commentError && (
                            <div className="text-xs text-destructive">
                              {commentError.message}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label={`Re-lookup ${entry.hostname}`}
                              title={`Re-lookup IP using ${selectedDnsServerName}`}
                              disabled={relookupEntryId !== null}
                              onClick={() => onRelookupRow(entry)}
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                              <span>
                                {relookupEntryId === entry.id
                                  ? "..."
                                  : "Re-lookup"}
                              </span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label={`Edit ${entry.hostname}`}
                              onClick={() => onStartEdit(entry)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Edit</span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="destructive"
                              aria-label={`Delete ${entry.hostname}`}
                              onClick={() => onDeleteEntry(entry.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              <span>Delete</span>
                            </Button>
                          </div>
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>

          {totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/20 px-4 py-2.5 text-xs">
              <span className="text-muted-foreground">
                Showing {safePage * pageSize + 1}–
                {Math.min((safePage + 1) * pageSize, visibleEntries.length)} of{" "}
                {visibleEntries.length}
              </span>
              <Pagination aria-label="Table pagination">
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious
                      disabled={safePage === 0}
                      onClick={() => onPageChange(Math.max(0, safePage - 1))}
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
                          onClick={() => onPageChange(item)}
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
                        onPageChange(Math.min(totalPages - 1, safePage + 1))
                      }
                    />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

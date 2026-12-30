import {
  useCallback,
  useDeferredValue,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { PAGE_SIZE } from "@/constants/editor";
import {
  computeFilterCounts,
  cycleSortState,
  filterEntries,
  getEntryIssueFlagsMap,
  sortEntries,
} from "@/helpers/hostsFilters";
import type {
  EditDraft,
  EntryIssueFlags,
  FilterCounts,
  QuickFilter,
  SortColumn,
  SortState,
} from "@/types/editorState";
import type {
  HostEntry,
  HostsDocument,
  ValidationError,
} from "@/types/hostsApi";

export interface UseTableSelectionOptions {
  currentDocument: HostsDocument | null;
  validationErrors: ValidationError[];
  onCommitDocument: (next: HostsDocument) => void;
}

export interface UseTableSelectionResult {
  entries: HostEntry[];
  issueFlagsByEntryId: Map<string, EntryIssueFlags>;
  filterCounts: FilterCounts;
  visibleEntries: HostEntry[];
  pagedEntries: HostEntry[];
  totalPages: number;
  safePage: number;
  searchQuery: string;
  activeFilter: QuickFilter;
  sortState: SortState;
  activeSelectedIds: Set<string>;
  allVisibleSelected: boolean;
  someVisibleSelected: boolean;
  editDraft: EditDraft | null;
  setEditDraft: Dispatch<SetStateAction<EditDraft | null>>;
  errorsByEntryId: Map<string, ValidationError[]>;
  resetTableState: () => void;
  handleSearchChange: (query: string) => void;
  handleFilterChange: (filter: QuickFilter) => void;
  handleSortChange: (column: SortColumn) => void;
  setCurrentPage: Dispatch<SetStateAction<number>>;
  handleToggleRowSelect: (id: string) => void;
  handleToggleSelectAllVisible: () => void;
  clearSelection: () => void;
  handleBulkSetEnabled: (enabled: boolean) => void;
  handleBulkDelete: () => void;
  handleToggleEntry: (id: string) => void;
  handleDeleteEntry: (id: string) => void;
  handleStartEdit: (entry: HostEntry) => void;
  handleSaveEdit: () => void;
}

/** Manage hosts table filtering, sorting, pagination, multi-row selection, bulk actions, and inline row editing. */
export function useTableSelection({
  currentDocument,
  validationErrors,
  onCommitDocument,
}: UseTableSelectionOptions): UseTableSelectionResult {
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [activeFilter, setActiveFilter] = useState<QuickFilter>("all");
  const [sortState, setSortState] = useState<SortState>(null);
  const [currentPage, setCurrentPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  /** Reset table search, filter, sort, pagination, selection, and inline edit state when loading a new file. */
  const resetTableState = useCallback(() => {
    setEditDraft(null);
    setSearchQuery("");
    setActiveFilter("all");
    setSortState(null);
    setCurrentPage(0);
    setSelectedIds(new Set());
  }, []);

  /** Clear all selected table row IDs. */
  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
  }, []);

  /** Update the table search query and reset pagination to the first page. */
  function handleSearchChange(query: string) {
    setSearchQuery(query);
    setCurrentPage(0);
  }

  /** Update the active quick-filter chip and reset pagination to the first page. */
  function handleFilterChange(filter: QuickFilter) {
    setActiveFilter(filter);
    setCurrentPage(0);
  }

  /** Cycle column sort state (asc -> desc -> unsorted) and reset pagination to the first page. */
  function handleSortChange(column: SortColumn) {
    setSortState((prev) => cycleSortState(prev, column));
    setCurrentPage(0);
  }

  /** Toggle a host entry's enabled/commented status and commit the updated document. */
  function handleToggleEntry(id: string) {
    if (!currentDocument) return;
    const nextNodes = currentDocument.nodes.map((node) =>
      node.kind === "entry" && node.id === id
        ? { ...node, enabled: !node.enabled }
        : node,
    );
    onCommitDocument({ nodes: nextNodes });
  }

  /** Delete a single host entry by ID, clearing its inline edit draft if active. */
  function handleDeleteEntry(id: string) {
    if (!currentDocument) return;
    if (editDraft?.id === id) {
      setEditDraft(null);
    }
    const nextNodes = currentDocument.nodes.filter(
      (node) => !(node.kind === "entry" && node.id === id),
    );
    onCommitDocument({ nodes: nextNodes });
  }

  /** Populate the inline row edit draft from the selected host entry. */
  function handleStartEdit(entry: HostEntry) {
    setEditDraft({
      id: entry.id,
      ip: entry.ip,
      hostname: entry.hostname,
      comment: entry.comment ?? "",
    });
  }

  /** Commit trimmed inline row edits to the document and exit edit mode. */
  function handleSaveEdit() {
    if (!currentDocument || !editDraft) return;
    const ip = editDraft.ip.trim();
    const hostname = editDraft.hostname.trim();
    if (!ip || !hostname) return;

    const comment = editDraft.comment.trim() || null;
    const nextNodes = currentDocument.nodes.map((node) =>
      node.kind === "entry" && node.id === editDraft.id
        ? { ...node, ip, hostname, comment }
        : node,
    );
    onCommitDocument({ nodes: nextNodes });
    setEditDraft(null);
  }

  const entries: HostEntry[] = useMemo(
    () =>
      currentDocument
        ? currentDocument.nodes.filter(
            (node): node is HostEntry => node.kind === "entry",
          )
        : [],
    [currentDocument],
  );

  const issueFlagsByEntryId = useMemo(
    () => getEntryIssueFlagsMap(entries),
    [entries],
  );

  const filterCounts = useMemo(
    () => computeFilterCounts(entries, issueFlagsByEntryId),
    [entries, issueFlagsByEntryId],
  );

  const visibleEntries = useMemo(() => {
    const filtered = filterEntries(
      entries,
      activeFilter,
      deferredSearchQuery,
      issueFlagsByEntryId,
    );
    return sortEntries(filtered, sortState);
  }, [entries, activeFilter, deferredSearchQuery, issueFlagsByEntryId, sortState]);

  const totalPages = Math.max(1, Math.ceil(visibleEntries.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages - 1);
  const pagedEntries = useMemo(() => {
    if (visibleEntries.length <= PAGE_SIZE) return visibleEntries;
    const start = safePage * PAGE_SIZE;
    return visibleEntries.slice(start, start + PAGE_SIZE);
  }, [visibleEntries, safePage]);

  const activeSelectedIds = useMemo(() => {
    if (selectedIds.size === 0) return selectedIds;
    const validIds = new Set(entries.map((e) => e.id));
    const next = new Set<string>();
    for (const id of selectedIds) {
      if (validIds.has(id)) next.add(id);
    }
    return next;
  }, [entries, selectedIds]);

  const allVisibleSelected =
    visibleEntries.length > 0 &&
    visibleEntries.every((entry) => activeSelectedIds.has(entry.id));

  const someVisibleSelected =
    !allVisibleSelected &&
    visibleEntries.some((entry) => activeSelectedIds.has(entry.id));

  /** Toggle selection membership for a single table row ID. */
  function handleToggleRowSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  /** Select or deselect all currently visible entries across the filtered table. */
  function handleToggleSelectAllVisible() {
    if (visibleEntries.length === 0) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const entry of visibleEntries) {
          next.delete(entry.id);
        }
      } else {
        for (const entry of visibleEntries) {
          next.add(entry.id);
        }
      }
      return next;
    });
  }

  /** Enable or disable all currently selected entries in a single history commit and clear selection. */
  function handleBulkSetEnabled(enabled: boolean) {
    if (!currentDocument || activeSelectedIds.size === 0) return;
    const nextNodes = currentDocument.nodes.map((node) =>
      node.kind === "entry" && activeSelectedIds.has(node.id)
        ? { ...node, enabled }
        : node,
    );
    onCommitDocument({ nodes: nextNodes });
    setSelectedIds(new Set());
  }

  /** Delete all currently selected entries in a single history commit and clear selection. */
  function handleBulkDelete() {
    if (!currentDocument || activeSelectedIds.size === 0) return;
    if (editDraft && activeSelectedIds.has(editDraft.id)) {
      setEditDraft(null);
    }
    const nextNodes = currentDocument.nodes.filter(
      (node) => !(node.kind === "entry" && activeSelectedIds.has(node.id)),
    );
    onCommitDocument({ nodes: nextNodes });
    setSelectedIds(new Set());
  }

  const errorsByEntryId = useMemo(() => {
    const map = new Map<string, ValidationError[]>();
    for (const err of validationErrors) {
      const list = map.get(err.entryId) ?? [];
      list.push(err);
      map.set(err.entryId, list);
    }
    return map;
  }, [validationErrors]);

  return {
    entries,
    issueFlagsByEntryId,
    filterCounts,
    visibleEntries,
    pagedEntries,
    totalPages,
    safePage,
    searchQuery,
    activeFilter,
    sortState,
    activeSelectedIds,
    allVisibleSelected,
    someVisibleSelected,
    editDraft,
    setEditDraft,
    errorsByEntryId,
    resetTableState,
    handleSearchChange,
    handleFilterChange,
    handleSortChange,
    setCurrentPage,
    handleToggleRowSelect,
    handleToggleSelectAllVisible,
    clearSelection,
    handleBulkSetEnabled,
    handleBulkDelete,
    handleToggleEntry,
    handleDeleteEntry,
    handleStartEdit,
    handleSaveEdit,
  };
}

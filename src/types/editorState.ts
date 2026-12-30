import type { DnsARecord } from "@/types/dnsApi";

export type EditorView = "table" | "raw";

export interface FeedbackBanner {
  kind: "success" | "error";
  message: string;
}

export type QuickFilter =
  | "all"
  | "active"
  | "disabled"
  | "duplicates"
  | "conflicts";

export interface EntryIssueFlags {
  duplicate: boolean;
  conflict: boolean;
}

export interface FilterCounts {
  all: number;
  active: number;
  disabled: number;
  duplicates: number;
  conflicts: number;
}

export type SortColumn = "status" | "ip" | "hostname" | "comment";

export type SortDirection = "asc" | "desc";

export type SortState = {
  column: SortColumn;
  direction: SortDirection;
} | null;

export interface EditDraft {
  id: string;
  ip: string;
  hostname: string;
  comment: string;
}

export interface BulkReadyEntry {
  hostname: string;
  record: DnsARecord;
  serverName: string;
}

export type PendingUnsavedAction = "open" | "close" | "restore";

export interface FileMeta {
  path: string;
  isSystemHosts: boolean;
}

import type { DnsARecord } from "@/types/dnsApi";
import type { HostsDocument } from "@/types/hostsApi";

export type EditorView = "table" | "raw";

export interface DocumentHistory {
  past: HostsDocument[];
  present: HostsDocument;
  future: HostsDocument[];
}

export interface IpPickerState {
  hostname: string;
  serverName: string;
  records: DnsARecord[];
  targetEntryId?: string;
}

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

export type DuplicateStatus = "duplicate" | "conflict";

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

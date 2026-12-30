import type { BackupEntry } from "@/types/backupApi";
import type { DnsFlushResult } from "@/types/dnsApi";

export interface HostEntry {
  kind: "entry";
  id: string;
  enabled: boolean;
  ip: string;
  hostname: string;
  comment: string | null;
}

export type HostsNode =
  | { kind: "blank"; raw: string }
  | { kind: "comment"; raw: string }
  | HostEntry;

export interface HostsDocument {
  nodes: HostsNode[];
}

export interface LoadedHosts {
  path: string;
  isSystemHosts: boolean;
  document: HostsDocument;
  rawText: string;
}

export type UpsertAction = "added" | "updated" | "reenabled";

export interface UpsertResult {
  document: HostsDocument;
  entry: HostEntry;
  action: UpsertAction;
  removedDuplicates: number;
}

export interface SavedHosts {
  path: string;
  isSystemHosts: boolean;
  rawText: string;
  backup?: BackupEntry | null;
  flushResult?: DnsFlushResult | null;
}

export type ValidationField = "ip" | "hostname" | "comment";

export interface ValidationError {
  entryId: string;
  field: ValidationField;
  message: string;
}

export type SaveError =
  | { kind: "validation"; errors: ValidationError[] }
  | { kind: "io"; message: string };

export interface RawSyntaxError {
  line: number;
  message: string;
}

export interface ParseRawResult {
  document: HostsDocument;
  errors: RawSyntaxError[];
}

export type DedupRemovalReason =
  | "exact_duplicate"
  | "superseded_ip"
  | "disabled_shadow";

export interface DedupRemovedEntry {
  entry: HostEntry;
  reason: DedupRemovalReason;
}

export interface DedupGroup {
  hostname: string;
  survivor: HostEntry;
  removed: DedupRemovedEntry[];
}

export interface DedupPreview {
  groups: DedupGroup[];
  totalRemoved: number;
  document: HostsDocument;
}

export type IpFamily = "ipv4" | "ipv6" | "other";

export type DuplicateRemovalReason = "exact_duplicate" | "disabled_shadow";

export interface DuplicateRemovedEntry {
  entry: HostEntry;
  reason: DuplicateRemovalReason;
}

export interface DuplicateGroup {
  ip: string;
  hostname: string;
  survivor: HostEntry;
  removed: DuplicateRemovedEntry[];
}

export interface DuplicatesPreview {
  groups: DuplicateGroup[];
  totalRemoved: number;
  document: HostsDocument;
}

export interface ConflictIpOption {
  canonicalIp: string;
  representative: HostEntry;
  entryIds: string[];
}

export interface ConflictGroup {
  groupKey: string;
  hostname: string;
  ipFamily: IpFamily;
  defaultCanonicalIp: string;
  options: ConflictIpOption[];
}

export interface ConflictsPreview {
  groups: ConflictGroup[];
  totalConflictingEntries: number;
}

export interface ConflictResolutionChoice {
  groupKey: string;
  chosenCanonicalIp: string | null;
}

export interface ResolveConflictsResult {
  document: HostsDocument;
  removedCount: number;
}

export interface ImportHostsPreview {
  path: string;
  document: HostsDocument;
  entryCount: number;
  errors: RawSyntaxError[];
}

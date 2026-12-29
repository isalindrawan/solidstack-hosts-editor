export type ThemePreference = "system" | "light" | "dark";

export interface AppSettings {
  theme: ThemePreference;
  autoFlushDns: boolean;
}

export interface BackupEntry {
  id: string;
  filename: string;
  sourcePath: string;
  createdAt: string;
  sizeBytes: number;
}

export interface BackupContent {
  backup: BackupEntry;
  rawText: string;
}

export interface DnsFlushResult {
  success: boolean;
  message: string;
}

export interface RestoredBackup extends LoadedHosts {
  backupId: string;
  flushResult?: DnsFlushResult | null;
}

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

export type ValidationField = "ip" | "hostname";

export interface ValidationError {
  entryId: string;
  field: ValidationField;
  message: string;
}

export type SaveError =
  | { kind: "validation"; errors: ValidationError[] }
  | { kind: "io"; message: string };

export type EditorView = "table" | "raw";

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

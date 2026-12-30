export type ThemePreference = "system" | "light" | "dark";

export type DnsProtocol = "doh" | "udp_tcp";

export interface DnsServer {
  id: string;
  name: string;
  protocol: DnsProtocol;
  endpoint: string;
  builtin: boolean;
}

export interface DnsARecord {
  ip: string;
  ttl: number;
}

export interface DnsLookupResult {
  input: string;
  hostname: string;
  records: DnsARecord[];
  serverId: string;
  serverName: string;
  error: string | null;
}

export interface LookupMetadata {
  ttl: number;
  serverName: string;
  resolvedAt: string;
}

export const DEFAULT_DNS_SERVER_ID = "cloudflare-doh";

export const BUILTIN_DNS_PRESETS: DnsServer[] = [
  {
    id: "cloudflare-doh",
    name: "Cloudflare (DoH)",
    protocol: "doh",
    endpoint: "https://cloudflare-dns.com/dns-query",
    builtin: true,
  },
  {
    id: "google-doh",
    name: "Google (DoH)",
    protocol: "doh",
    endpoint: "https://dns.google/dns-query",
    builtin: true,
  },
  {
    id: "quad9-doh",
    name: "Quad9 (DoH)",
    protocol: "doh",
    endpoint: "https://dns.quad9.net/dns-query",
    builtin: true,
  },
  {
    id: "adguard-doh",
    name: "AdGuard (DoH)",
    protocol: "doh",
    endpoint: "https://dns.adguard-dns.com/dns-query",
    builtin: true,
  },
  {
    id: "cloudflare-udp",
    name: "Cloudflare (UDP/TCP)",
    protocol: "udp_tcp",
    endpoint: "1.1.1.1:53",
    builtin: true,
  },
  {
    id: "google-udp",
    name: "Google (UDP/TCP)",
    protocol: "udp_tcp",
    endpoint: "8.8.8.8:53",
    builtin: true,
  },
  {
    id: "quad9-udp",
    name: "Quad9 (UDP/TCP)",
    protocol: "udp_tcp",
    endpoint: "9.9.9.9:53",
    builtin: true,
  },
  {
    id: "adguard-udp",
    name: "AdGuard (UDP/TCP)",
    protocol: "udp_tcp",
    endpoint: "94.140.14.14:53",
    builtin: true,
  },
];

export interface AppSettings {
  theme: ThemePreference;
  autoFlushDns: boolean;
  selectedDnsServerId?: string;
  customDnsServers?: DnsServer[];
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

export type ValidationField = "ip" | "hostname" | "comment";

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

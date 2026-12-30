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

export interface DnsFlushResult {
  success: boolean;
  message: string;
}

export interface LookupMetadata {
  ttl: number;
  serverName: string;
  resolvedAt: string;
}

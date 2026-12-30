import type { DnsFlushResult } from "@/types/dnsApi";
import type { LoadedHosts } from "@/types/hostsApi";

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

export interface RestoredBackup extends LoadedHosts {
  backupId: string;
  flushResult?: DnsFlushResult | null;
}

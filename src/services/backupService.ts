import { invoke } from "@tauri-apps/api/core";
import type {
  BackupContent,
  BackupEntry,
  RestoredBackup,
} from "@/types/backupApi";

/** Create a timestamped backup snapshot of the hosts file at the given path. */
export function createBackup(path: string): Promise<BackupEntry> {
  return invoke<BackupEntry>("create_backup", { path });
}

/** List all available hosts file backups stored by the backend. */
export function listBackups(): Promise<BackupEntry[]> {
  return invoke<BackupEntry[]>("list_backups");
}

/** Read the metadata and raw text contents of a specific backup snapshot. */
export function readBackup(backupId: string): Promise<BackupContent> {
  return invoke<BackupContent>("read_backup", { backupId });
}

/** Restore a specific backup snapshot to disk and return the reloaded hosts state. */
export function restoreBackup(backupId: string): Promise<RestoredBackup> {
  return invoke<RestoredBackup>("restore_backup", { backupId });
}

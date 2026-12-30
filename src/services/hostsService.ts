import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type {
  ConflictResolutionChoice,
  ConflictsPreview,
  DuplicatesPreview,
  HostsDocument,
  ImportHostsPreview,
  LoadedHosts,
  ParseRawResult,
  ResolveConflictsResult,
  SavedHosts,
  UpsertResult,
} from "@/types/hostsApi";

/** Load and parse a hosts file (defaults to the system hosts path when omitted). */
export function loadHosts(path?: string): Promise<LoadedHosts> {
  return invoke<LoadedHosts>("load_hosts", path ? { path } : undefined);
}

/** Serialize a structured hosts document back into raw hosts file text. */
export function serializeHosts(document: HostsDocument): Promise<string> {
  return invoke<string>("serialize_hosts", { document });
}

/** Parse raw hosts file text into a structured document and any syntax errors. */
export function parseRawHosts(rawText: string): Promise<ParseRawResult> {
  return invoke<ParseRawResult>("parse_raw_hosts", { rawText });
}

/** Save a structured hosts document to disk, optionally flushing the OS DNS cache. */
export function saveHosts(
  path: string,
  document: HostsDocument,
  flushDns: boolean,
): Promise<SavedHosts> {
  return invoke<SavedHosts>("save_hosts", { path, document, flushDns });
}

/** Export a structured hosts document to an arbitrary file path. */
export function exportHosts(
  path: string,
  document: HostsDocument,
): Promise<string> {
  return invoke<string>("export_hosts", { path, document });
}

/** Read and parse a hosts file to preview its entries before importing. */
export function readHostsForImport(path: string): Promise<ImportHostsPreview> {
  return invoke<ImportHostsPreview>("read_hosts_for_import", { path });
}

/** Insert, update, or re-enable a host entry in a document via the backend rules. */
export function upsertHostEntry(
  document: HostsDocument,
  ip: string,
  hostname: string,
  comment: string | null,
): Promise<UpsertResult> {
  return invoke<UpsertResult>("upsert_host_entry", {
    document,
    ip,
    hostname,
    comment,
  });
}

/** Compute a preview of exact duplicate and disabled-shadow entries to remove. */
export function previewDuplicates(
  document: HostsDocument,
): Promise<DuplicatesPreview> {
  return invoke<DuplicatesPreview>("preview_duplicates", { document });
}

/** Compute a preview of hostname IP conflicts grouped by hostname and IP family. */
export function previewConflicts(
  document: HostsDocument,
): Promise<ConflictsPreview> {
  return invoke<ConflictsPreview>("preview_conflicts", { document });
}

/** Apply user conflict resolution choices to a hosts document. */
export function resolveConflicts(
  document: HostsDocument,
  choices: ConflictResolutionChoice[],
): Promise<ResolveConflictsResult> {
  return invoke<ResolveConflictsResult>("resolve_conflicts", {
    document,
    choices,
  });
}

/** Open a native single-file picker dialog and return the chosen path or null. */
export async function openHostsFileDialog(
  title: string,
): Promise<string | null> {
  const selected = await open({
    multiple: false,
    directory: false,
    title,
  });
  return typeof selected === "string" && selected.length > 0 ? selected : null;
}

/** Open a native save-file dialog and return the chosen path or null. */
export async function saveHostsFileDialog(
  title: string,
  defaultPath?: string,
): Promise<string | null> {
  const selected = await save({
    defaultPath,
    title,
  });
  return typeof selected === "string" && selected.length > 0 ? selected : null;
}

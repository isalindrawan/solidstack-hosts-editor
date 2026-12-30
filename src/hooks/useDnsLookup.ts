import {
  useCallback,
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import { extractErrorMessage } from "@/helpers/errorUtils";
import { getLookupMetaKey } from "@/helpers/hostsDocument";
import { lookupDnsSingle } from "@/services/dnsService";
import { upsertHostEntry } from "@/services/hostsService";
import type { DnsARecord, DnsServer, LookupMetadata } from "@/types/dnsApi";
import type { BulkReadyEntry, FeedbackBanner } from "@/types/editorState";
import type { HostEntry, HostsDocument } from "@/types/hostsApi";

export interface IpPickerState {
  hostname: string;
  serverName: string;
  records: DnsARecord[];
  targetEntryId?: string;
}

export interface UseDnsLookupOptions {
  currentDocument: HostsDocument | null;
  selectedDnsServer: DnsServer;
  onCommitDocument: (next: HostsDocument) => void;
  onBeforeOpenUrlModal: () => void;
}

export interface UseDnsLookupResult {
  lookupMetaByEntryId: Record<string, LookupMetadata>;
  clearLookupMeta: () => void;
  feedbackBanner: FeedbackBanner | null;
  dismissFeedbackBanner: () => void;
  isUrlModalOpen: boolean;
  urlModalMode: "single" | "bulk";
  setUrlModalMode: Dispatch<SetStateAction<"single" | "bulk">>;
  urlInput: string;
  setUrlInput: Dispatch<SetStateAction<string>>;
  urlLookupLoading: boolean;
  bulkApplying: boolean;
  urlLookupError: string | null;
  ipPicker: IpPickerState | null;
  closeIpPicker: () => void;
  relookupEntryId: string | null;
  handleOpenUrlModal: () => void;
  handleCloseUrlModal: () => void;
  handleApplyBulkEntries: (items: BulkReadyEntry[]) => Promise<void>;
  handleUrlLookupSubmit: (e: FormEvent) => Promise<void>;
  handlePickIp: (record: DnsARecord) => Promise<void>;
  handleRelookupRow: (entry: HostEntry) => Promise<void>;
}

/** Manage single/bulk DNS lookup flows, multi-IP picker state, row re-lookup, and lookup metadata badges. */
export function useDnsLookup({
  currentDocument,
  selectedDnsServer,
  onCommitDocument,
  onBeforeOpenUrlModal,
}: UseDnsLookupOptions): UseDnsLookupResult {
  const [lookupMetaByEntryId, setLookupMetaByEntryId] = useState<
    Record<string, LookupMetadata>
  >({});
  const [feedbackBanner, setFeedbackBanner] = useState<FeedbackBanner | null>(
    null,
  );
  const [isUrlModalOpen, setIsUrlModalOpen] = useState(false);
  const [urlModalMode, setUrlModalMode] = useState<"single" | "bulk">("single");
  const [urlInput, setUrlInput] = useState("");
  const [urlLookupLoading, setUrlLookupLoading] = useState(false);
  const [bulkApplying, setBulkApplying] = useState(false);
  const [urlLookupError, setUrlLookupError] = useState<string | null>(null);
  const [ipPicker, setIpPicker] = useState<IpPickerState | null>(null);
  const [relookupEntryId, setRelookupEntryId] = useState<string | null>(null);

  /** Clear cached DNS lookup metadata badges when a new hosts file is loaded. */
  const clearLookupMeta = useCallback(() => {
    setLookupMetaByEntryId({});
  }, []);

  /** Dismiss the active DNS lookup feedback banner. */
  const dismissFeedbackBanner = useCallback(() => {
    setFeedbackBanner(null);
  }, []);

  /** Close the multi-IP picker dialog without applying a record. */
  const closeIpPicker = useCallback(() => {
    setIpPicker(null);
  }, []);

  /** Upsert a resolved IPv4 record into the document and record its TTL/server metadata. */
  async function applyResolvedIp(
    hostname: string,
    record: DnsARecord,
    serverName: string,
  ): Promise<boolean> {
    if (!currentDocument) return false;
    try {
      const result = await upsertHostEntry(
        currentDocument,
        record.ip,
        hostname,
        null,
      );
      onCommitDocument(result.document);
      setLookupMetaByEntryId((prev) => ({
        ...prev,
        [getLookupMetaKey(
          result.entry.id,
          result.entry.ip,
          result.entry.hostname,
        )]: {
          ttl: record.ttl,
          serverName,
          resolvedAt: new Date().toISOString(),
        },
      }));
      const verb =
        result.action === "added"
          ? "Added"
          : result.action === "reenabled"
            ? "Re-enabled"
            : "Updated";
      setFeedbackBanner({
        kind: "success",
        message: `${verb} ${result.entry.hostname} → ${record.ip} (TTL ${record.ttl}s via ${serverName})`,
      });
      return true;
    } catch (err) {
      setFeedbackBanner({
        kind: "error",
        message: extractErrorMessage(err),
      });
      return false;
    }
  }

  /** Replace an existing host entry's IP address with a newly resolved A record and update lookup metadata. */
  function applyRelookupIp(
    entryId: string,
    record: DnsARecord,
    serverName: string,
  ): boolean {
    if (!currentDocument) return false;
    const targetNode = currentDocument.nodes.find(
      (node): node is HostEntry => node.kind === "entry" && node.id === entryId,
    );
    if (!targetNode) return false;

    const nextNodes = currentDocument.nodes.map((node) =>
      node.kind === "entry" && node.id === entryId
        ? { ...node, ip: record.ip }
        : node,
    );
    onCommitDocument({ nodes: nextNodes });
    setLookupMetaByEntryId((prev) => ({
      ...prev,
      [getLookupMetaKey(targetNode.id, record.ip, targetNode.hostname)]: {
        ttl: record.ttl,
        serverName,
        resolvedAt: new Date().toISOString(),
      },
    }));
    setFeedbackBanner({
      kind: "success",
      message: `Updated ${targetNode.hostname} → ${record.ip} (TTL ${record.ttl}s via ${serverName})`,
    });
    return true;
  }

  /** Reset Add-from-URL modal state, clear inline edits, and open the modal in single-lookup mode. */
  function handleOpenUrlModal() {
    onBeforeOpenUrlModal();
    setUrlModalMode("single");
    setUrlInput("");
    setUrlLookupError(null);
    setIsUrlModalOpen(true);
  }

  /** Close the Add-from-URL modal unless a bulk apply operation is in flight. */
  function handleCloseUrlModal() {
    if (bulkApplying) return;
    setIsUrlModalOpen(false);
    setUrlLookupError(null);
  }

  /** Sequentially upsert all selected bulk-resolved entries, commit once, and record lookup metadata. */
  async function handleApplyBulkEntries(items: BulkReadyEntry[]) {
    if (!currentDocument || items.length === 0 || bulkApplying) return;
    setBulkApplying(true);
    try {
      let nextDoc = currentDocument;
      let added = 0;
      let updated = 0;
      const newMeta: Record<string, LookupMetadata> = {};
      const resolvedAt = new Date().toISOString();

      for (const item of items) {
        const result = await upsertHostEntry(
          nextDoc,
          item.record.ip,
          item.hostname,
          null,
        );
        nextDoc = result.document;
        if (result.action === "added") {
          added += 1;
        } else {
          updated += 1;
        }
        newMeta[
          getLookupMetaKey(
            result.entry.id,
            result.entry.ip,
            result.entry.hostname,
          )
        ] = {
          ttl: item.record.ttl,
          serverName: item.serverName,
          resolvedAt,
        };
      }

      onCommitDocument(nextDoc);
      setLookupMetaByEntryId((prev) => ({ ...prev, ...newMeta }));
      setIsUrlModalOpen(false);
      const total = added + updated;
      setFeedbackBanner({
        kind: "success",
        message: `Applied ${total} ${total === 1 ? "entry" : "entries"} (${added} added, ${updated} updated).`,
      });
    } catch (err) {
      const message = extractErrorMessage(err);
      setFeedbackBanner({
        kind: "error",
        message,
      });
      throw new Error(message);
    } finally {
      setBulkApplying(false);
    }
  }

  /** Resolve a single URL/domain via the selected DNS server and either apply immediately or open the IP picker. */
  async function handleUrlLookupSubmit(e: FormEvent) {
    e.preventDefault();
    if (!currentDocument || urlLookupLoading) return;

    const trimmed = urlInput.trim();
    if (!trimmed) {
      setUrlLookupError("Enter a URL or domain name.");
      return;
    }

    setUrlLookupLoading(true);
    setUrlLookupError(null);
    try {
      const result = await lookupDnsSingle(trimmed, selectedDnsServer);

      if (result.error || result.records.length === 0) {
        setUrlLookupError(
          result.error ?? "No IPv4 (A) records found for this hostname.",
        );
        return;
      }

      if (result.records.length === 1) {
        const applied = await applyResolvedIp(
          result.hostname,
          result.records[0],
          result.serverName,
        );
        if (applied) {
          setIsUrlModalOpen(false);
        }
      } else {
        setIsUrlModalOpen(false);
        setIpPicker({
          hostname: result.hostname,
          serverName: result.serverName,
          records: result.records,
        });
      }
    } catch (err) {
      setUrlLookupError(extractErrorMessage(err));
    } finally {
      setUrlLookupLoading(false);
    }
  }

  /** Apply the IP record chosen from the multi-IP picker to either an existing row or a new upsert. */
  async function handlePickIp(record: DnsARecord) {
    if (!ipPicker) return;
    const { hostname, serverName, targetEntryId } = ipPicker;
    setIpPicker(null);
    if (targetEntryId) {
      applyRelookupIp(targetEntryId, record, serverName);
    } else {
      await applyResolvedIp(hostname, record, serverName);
    }
  }

  /** Re-resolve DNS A records for an existing host row and apply directly or prompt with the IP picker. */
  async function handleRelookupRow(entry: HostEntry) {
    if (!currentDocument || relookupEntryId !== null) return;
    setRelookupEntryId(entry.id);
    setFeedbackBanner(null);
    try {
      const result = await lookupDnsSingle(entry.hostname, selectedDnsServer);

      if (result.error || result.records.length === 0) {
        setFeedbackBanner({
          kind: "error",
          message: `Re-lookup failed for ${entry.hostname}: ${result.error ?? "No IPv4 (A) records found."}`,
        });
        return;
      }

      if (result.records.length === 1) {
        applyRelookupIp(entry.id, result.records[0], result.serverName);
      } else {
        setIpPicker({
          hostname: result.hostname,
          serverName: result.serverName,
          records: result.records,
          targetEntryId: entry.id,
        });
      }
    } catch (err) {
      setFeedbackBanner({
        kind: "error",
        message: `Re-lookup failed for ${entry.hostname}: ${extractErrorMessage(err)}`,
      });
    } finally {
      setRelookupEntryId(null);
    }
  }

  return {
    lookupMetaByEntryId,
    clearLookupMeta,
    feedbackBanner,
    dismissFeedbackBanner,
    isUrlModalOpen,
    urlModalMode,
    setUrlModalMode,
    urlInput,
    setUrlInput,
    urlLookupLoading,
    bulkApplying,
    urlLookupError,
    ipPicker,
    closeIpPicker,
    relookupEntryId,
    handleOpenUrlModal,
    handleCloseUrlModal,
    handleApplyBulkEntries,
    handleUrlLookupSubmit,
    handlePickIp,
    handleRelookupRow,
  };
}

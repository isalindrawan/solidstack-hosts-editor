import { canonicalizeIp } from "@/helpers/ipUtils";
import type {
  EntryIssueFlags,
  FilterCounts,
  QuickFilter,
  SortColumn,
  SortState,
} from "@/types/editorState";
import type { HostEntry, HostsDocument, IpFamily } from "@/types/hostsApi";

const ENTRY_ID_REGEX = /^entry-(\d+)$/;

// Normalizes a hostname for case-insensitive comparison by trimming whitespace and trailing dots.
export function normalizeHostname(hostname: string): string {
  return hostname.trim().replace(/\.+$/, "").toLowerCase();
}

// Computes per-entry duplicate (same canonical IP + hostname) and conflict (same hostname + IP family with distinct IPs) flags.
export function getEntryIssueFlagsMap(
  entries: HostEntry[],
): Map<string, EntryIssueFlags> {
  const exactPairCounts = new Map<string, number>();
  const hostFamilyIps = new Map<string, Set<string>>();
  const parsed = entries.map((entry) => {
    const normHost = normalizeHostname(entry.hostname);
    const { canonicalIp, family } = canonicalizeIp(entry.ip);
    if (normHost) {
      const pairKey = `${canonicalIp}\0${normHost}`;
      exactPairCounts.set(pairKey, (exactPairCounts.get(pairKey) ?? 0) + 1);

      const hostFamilyKey = `${normHost}\0${family}`;
      let ips = hostFamilyIps.get(hostFamilyKey);
      if (!ips) {
        ips = new Set<string>();
        hostFamilyIps.set(hostFamilyKey, ips);
      }
      ips.add(canonicalIp);
    }
    return { entry, normHost, canonicalIp, family };
  });

  const result = new Map<string, EntryIssueFlags>();
  for (const { entry, normHost, canonicalIp, family } of parsed) {
    if (!normHost) {
      result.set(entry.id, { duplicate: false, conflict: false });
      continue;
    }
    const duplicate =
      (exactPairCounts.get(`${canonicalIp}\0${normHost}`) ?? 0) >= 2;
    const conflict =
      (hostFamilyIps.get(`${normHost}\0${family}`)?.size ?? 0) >= 2;
    result.set(entry.id, { duplicate, conflict });
  }
  return result;
}

// Aggregates counts for the quick-filter chips (all, active, disabled, duplicates, conflicts) in a single pass.
export function computeFilterCounts(
  entries: HostEntry[],
  flagsByEntryId: Map<string, EntryIssueFlags>,
): FilterCounts {
  let active = 0;
  let disabled = 0;
  let duplicates = 0;
  let conflicts = 0;

  for (const entry of entries) {
    if (entry.enabled) {
      active += 1;
    } else {
      disabled += 1;
    }
    const flags = flagsByEntryId.get(entry.id);
    if (flags?.duplicate) duplicates += 1;
    if (flags?.conflict) conflicts += 1;
  }

  return {
    all: entries.length,
    active,
    disabled,
    duplicates,
    conflicts,
  };
}

// Filters host entries by the active quick filter and a case-insensitive substring match against IP, hostname, or comment.
export function filterEntries(
  entries: HostEntry[],
  activeFilter: QuickFilter,
  searchQuery: string,
  flagsByEntryId: Map<string, EntryIssueFlags>,
): HostEntry[] {
  const needle = searchQuery.trim().toLowerCase();

  return entries.filter((entry) => {
    if (activeFilter === "active" && !entry.enabled) return false;
    if (activeFilter === "disabled" && entry.enabled) return false;
    if (
      activeFilter === "duplicates" &&
      !flagsByEntryId.get(entry.id)?.duplicate
    ) {
      return false;
    }
    if (
      activeFilter === "conflicts" &&
      !flagsByEntryId.get(entry.id)?.conflict
    ) {
      return false;
    }

    if (!needle) return true;

    return (
      entry.ip.toLowerCase().includes(needle) ||
      entry.hostname.toLowerCase().includes(needle) ||
      (entry.comment !== null && entry.comment.toLowerCase().includes(needle))
    );
  });
}

// Appends nodes from an imported HostsDocument onto the current document, minting fresh sequential entry IDs to avoid collisions.
export function mergeImportedDocument(
  current: HostsDocument,
  imported: HostsDocument,
): HostsDocument {
  let maxId = 0;
  for (const node of current.nodes) {
    if (node.kind === "entry") {
      const match = ENTRY_ID_REGEX.exec(node.id);
      if (match) {
        const num = Number(match[1]);
        if (num > maxId) maxId = num;
      }
    }
  }

  const reIdImported = imported.nodes.map((node) => {
    if (node.kind !== "entry") return { ...node };
    maxId += 1;
    return { ...node, id: `entry-${maxId}` };
  });

  return {
    nodes: [...current.nodes, ...reIdImported],
  };
}

// Advances a table column sort state through asc -> desc -> unsorted (null), resetting to asc when switching columns.
export function cycleSortState(
  current: SortState,
  column: SortColumn,
): SortState {
  if (!current || current.column !== column) {
    return { column, direction: "asc" };
  }
  if (current.direction === "asc") {
    return { column, direction: "desc" };
  }
  return null;
}

// Packs a canonical dotted-quad IPv4 string into an unsigned 32-bit integer for numeric sorting.
function ipv4ToUint32(canonicalIpv4: string): number {
  const parts = canonicalIpv4.split(".").map(Number);
  return (
    ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
  );
}

// Assigns a sort precedence rank to each IP family so IPv4 sorts before IPv6 and unrecognized strings last.
function ipFamilyRank(family: IpFamily): number {
  if (family === "ipv4") return 0;
  if (family === "ipv6") return 1;
  return 2;
}

// Compares two IP strings by family rank first, then numerically for IPv4 or lexicographically on canonical form otherwise.
function compareIps(a: string, b: string): number {
  const parsedA = canonicalizeIp(a);
  const parsedB = canonicalizeIp(b);
  const familyDiff =
    ipFamilyRank(parsedA.family) - ipFamilyRank(parsedB.family);
  if (familyDiff !== 0) return familyDiff;
  if (parsedA.family === "ipv4" && parsedB.family === "ipv4") {
    return ipv4ToUint32(parsedA.canonicalIp) - ipv4ToUint32(parsedB.canonicalIp);
  }
  return parsedA.canonicalIp.localeCompare(parsedB.canonicalIp);
}

// Returns a stably sorted copy of host entries for the active column/direction, preserving input order when unsorted.
export function sortEntries(
  entries: HostEntry[],
  sortState: SortState,
): HostEntry[] {
  if (!sortState) return entries;

  const { column, direction } = sortState;
  const dir = direction === "asc" ? 1 : -1;

  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((left, right) => {
      const a = left.entry;
      const b = right.entry;
      let cmp = 0;

      if (column === "status") {
        // Active (enabled: true) before Disabled (enabled: false) in ascending order
        cmp = (a.enabled === b.enabled ? 0 : a.enabled ? -1 : 1) * dir;
      } else if (column === "ip") {
        cmp = compareIps(a.ip, b.ip) * dir;
      } else if (column === "hostname") {
        cmp =
          normalizeHostname(a.hostname).localeCompare(
            normalizeHostname(b.hostname),
          ) * dir;
      } else if (column === "comment") {
        const ca = (a.comment ?? "").trim().toLowerCase();
        const cb = (b.comment ?? "").trim().toLowerCase();
        const aEmpty = ca.length === 0;
        const bEmpty = cb.length === 0;
        if (aEmpty && bEmpty) {
          cmp = 0;
        } else if (aEmpty) {
          return 1;
        } else if (bEmpty) {
          return -1;
        } else {
          cmp = ca.localeCompare(cb) * dir;
        }
      }

      return cmp !== 0 ? cmp : left.index - right.index;
    })
    .map((item) => item.entry);
}

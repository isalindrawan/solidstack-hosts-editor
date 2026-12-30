import type { HostEntry, HostsDocument, IpFamily } from "./types";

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

const IPV4_REGEX = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const HEX_GROUP_REGEX = /^[0-9a-fA-F]{1,4}$/;
const ENTRY_ID_REGEX = /^entry-(\d+)$/;

export function normalizeHostname(hostname: string): string {
  return hostname.trim().replace(/\.+$/, "").toLowerCase();
}

function parseIpv4Canonical(trimmed: string): string | null {
  const match = IPV4_REGEX.exec(trimmed);
  if (!match) return null;
  const octets: number[] = [];
  for (let i = 1; i <= 4; i += 1) {
    const part = match[i];
    if (part.length > 1 && part.startsWith("0")) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    octets.push(n);
  }
  return octets.join(".");
}

function parseIpv6Canonical(trimmed: string): string | null {
  if (!trimmed.includes(":")) return null;

  let working = trimmed;
  let embeddedIpv4Groups: [number, number] | null = null;
  const lastColon = working.lastIndexOf(":");
  if (lastColon !== -1 && working.slice(lastColon + 1).includes(".")) {
    const v4Canonical = parseIpv4Canonical(working.slice(lastColon + 1));
    if (v4Canonical === null) return null;
    const octets = v4Canonical.split(".").map(Number);
    embeddedIpv4Groups = [
      (octets[0] << 8) | octets[1],
      (octets[2] << 8) | octets[3],
    ];
    working =
      lastColon > 0 && working[lastColon - 1] === ":"
        ? working.slice(0, lastColon + 1)
        : working.slice(0, lastColon);
  }

  const doubleColonParts = working.split("::");
  if (doubleColonParts.length > 2) return null;

  const leftRaw = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
  const rightRaw =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(":")
      : [];

  if (
    leftRaw.some((g) => !HEX_GROUP_REGEX.test(g)) ||
    rightRaw.some((g) => !HEX_GROUP_REGEX.test(g))
  ) {
    return null;
  }

  const totalTargetGroups = embeddedIpv4Groups ? 6 : 8;
  let groups: number[];
  if (doubleColonParts.length === 1) {
    if (leftRaw.length !== totalTargetGroups) return null;
    groups = leftRaw.map((g) => parseInt(g, 16));
  } else {
    const missing = totalTargetGroups - (leftRaw.length + rightRaw.length);
    if (missing < 1) return null;
    groups = [
      ...leftRaw.map((g) => parseInt(g, 16)),
      ...Array<number>(missing).fill(0),
      ...rightRaw.map((g) => parseInt(g, 16)),
    ];
  }

  if (embeddedIpv4Groups) {
    groups.push(embeddedIpv4Groups[0], embeddedIpv4Groups[1]);
  }

  // Match Rust std::net::Ipv6Addr::fmt for IPv4-mapped addresses (::ffff:a.b.c.d)
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    const a = (groups[6] >> 8) & 0xff;
    const b = groups[6] & 0xff;
    const c = (groups[7] >> 8) & 0xff;
    const d = groups[7] & 0xff;
    return `::ffff:${a}.${b}.${c}.${d}`;
  }

  // RFC 5952: compress longest run of >= 2 zero groups
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  let curLen = 0;
  for (let i = 0; i < 8; i += 1) {
    if (groups[i] === 0) {
      if (curStart === -1) curStart = i;
      curLen += 1;
      if (curLen > bestLen) {
        bestStart = curStart;
        bestLen = curLen;
      }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }

  if (bestLen < 2) {
    return groups.map((g) => g.toString(16)).join(":");
  }

  const before = groups
    .slice(0, bestStart)
    .map((g) => g.toString(16))
    .join(":");
  const after = groups
    .slice(bestStart + bestLen)
    .map((g) => g.toString(16))
    .join(":");
  return `${before}::${after}`;
}

export function canonicalizeIp(ip: string): {
  canonicalIp: string;
  family: IpFamily;
} {
  const trimmed = ip.trim();
  const v4 = parseIpv4Canonical(trimmed);
  if (v4 !== null) {
    return { canonicalIp: v4, family: "ipv4" };
  }
  const v6 = parseIpv6Canonical(trimmed);
  if (v6 !== null) {
    return { canonicalIp: v6, family: "ipv6" };
  }
  return { canonicalIp: trimmed.toLowerCase(), family: "other" };
}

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
    if (activeFilter === "duplicates" && !flagsByEntryId.get(entry.id)?.duplicate) {
      return false;
    }
    if (activeFilter === "conflicts" && !flagsByEntryId.get(entry.id)?.conflict) {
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

export type SortColumn = "status" | "ip" | "hostname" | "comment";

export type SortDirection = "asc" | "desc";

export type SortState = {
  column: SortColumn;
  direction: SortDirection;
} | null;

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

function ipv4ToUint32(canonicalIpv4: string): number {
  const parts = canonicalIpv4.split(".").map(Number);
  return (
    ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
  );
}

function ipFamilyRank(family: IpFamily): number {
  if (family === "ipv4") return 0;
  if (family === "ipv6") return 1;
  return 2;
}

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

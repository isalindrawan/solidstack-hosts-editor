import type { HostEntry } from "./types";

export type QuickFilter = "all" | "active" | "disabled" | "duplicates";

export type DuplicateStatus = "duplicate" | "conflict";

export interface FilterCounts {
  all: number;
  active: number;
  disabled: number;
  duplicates: number;
}

export function normalizeHostname(hostname: string): string {
  return hostname.trim().replace(/\.+$/, "").toLowerCase();
}

export function getDuplicateStatusMap(
  entries: HostEntry[],
): Map<string, DuplicateStatus> {
  const byHost = new Map<string, Set<string>>();
  const counts = new Map<string, number>();

  for (const entry of entries) {
    const key = normalizeHostname(entry.hostname);
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    let ips = byHost.get(key);
    if (!ips) {
      ips = new Set<string>();
      byHost.set(key, ips);
    }
    ips.add(entry.ip.trim().toLowerCase());
  }

  const result = new Map<string, DuplicateStatus>();
  for (const [key, count] of counts) {
    if (count >= 2) {
      const distinctIps = byHost.get(key)?.size ?? 0;
      result.set(key, distinctIps > 1 ? "conflict" : "duplicate");
    }
  }

  return result;
}

export function computeFilterCounts(
  entries: HostEntry[],
  duplicateMap: Map<string, DuplicateStatus>,
): FilterCounts {
  let active = 0;
  let disabled = 0;
  let duplicates = 0;

  for (const entry of entries) {
    if (entry.enabled) {
      active += 1;
    } else {
      disabled += 1;
    }
    if (duplicateMap.has(normalizeHostname(entry.hostname))) {
      duplicates += 1;
    }
  }

  return {
    all: entries.length,
    active,
    disabled,
    duplicates,
  };
}

export function filterEntries(
  entries: HostEntry[],
  activeFilter: QuickFilter,
  searchQuery: string,
  duplicateMap: Map<string, DuplicateStatus>,
): HostEntry[] {
  const needle = searchQuery.trim().toLowerCase();

  return entries.filter((entry) => {
    if (activeFilter === "active" && !entry.enabled) return false;
    if (activeFilter === "disabled" && entry.enabled) return false;
    if (
      activeFilter === "duplicates" &&
      !duplicateMap.has(normalizeHostname(entry.hostname))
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

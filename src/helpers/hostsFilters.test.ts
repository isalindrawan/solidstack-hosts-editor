import { describe, expect, it } from "vitest";
import {
  computeFilterCounts,
  cycleSortState,
  filterEntries,
  getEntryIssueFlagsMap,
  mergeImportedDocument,
  sortEntries,
} from "@/helpers/hostsFilters";
import { canonicalizeIp } from "@/helpers/ipUtils";
import type { HostEntry, HostsDocument } from "@/types/hostsApi";

function makeEntry(
  id: string,
  ip: string,
  hostname: string,
  enabled = true,
  comment: string | null = null,
): HostEntry {
  return { kind: "entry", id, enabled, ip, hostname, comment };
}

describe("hostsFilters (split duplicates & conflicts + import merge)", () => {
  it("flags exact IP+hostname duplicates while allowing same IP with different subdomains", () => {
    const entries = [
      makeEntry("entry-1", "172.67.147.43", "en.example.com"),
      makeEntry("entry-2", "172.67.147.43", "EN.EXAMPLE.COM."),
      makeEntry("entry-3", "172.67.147.43", "www.example.com"),
    ];

    const flags = getEntryIssueFlagsMap(entries);
    expect(flags.get("entry-1")).toEqual({ duplicate: true, conflict: false });
    expect(flags.get("entry-2")).toEqual({ duplicate: true, conflict: false });
    expect(flags.get("entry-3")).toEqual({ duplicate: false, conflict: false });
  });

  it("canonicalizes equivalent IPv6 writings as duplicates and allows dual-stack IPv4+IPv6", () => {
    expect(canonicalizeIp("0:0:0:0:0:0:0:1")).toEqual({
      canonicalIp: "::1",
      family: "ipv6",
    });
    expect(canonicalizeIp("FE80:0000:0000:0000::1")).toEqual({
      canonicalIp: "fe80::1",
      family: "ipv6",
    });
    expect(canonicalizeIp("::ffff:192.0.2.1")).toEqual({
      canonicalIp: "::ffff:192.0.2.1",
      family: "ipv6",
    });
    expect(canonicalizeIp("0:0:0:0:0:ffff:c000:0201")).toEqual({
      canonicalIp: "::ffff:192.0.2.1",
      family: "ipv6",
    });

    const entries = [
      makeEntry("entry-1", "127.0.0.1", "localhost"),
      makeEntry("entry-2", "::1", "localhost"),
      makeEntry("entry-3", "0:0:0:0:0:0:0:1", "ipv6.local"),
      makeEntry("entry-4", "::1", "ipv6.local"),
    ];

    const flags = getEntryIssueFlagsMap(entries);
    expect(flags.get("entry-1")).toEqual({ duplicate: false, conflict: false });
    expect(flags.get("entry-2")).toEqual({ duplicate: false, conflict: false });
    expect(flags.get("entry-3")).toEqual({ duplicate: true, conflict: false });
    expect(flags.get("entry-4")).toEqual({ duplicate: true, conflict: false });
  });

  it("flags entries that are both duplicates and conflicts and separates filter counts", () => {
    const entries = [
      makeEntry("entry-1", "1.1.1.1", "app.local"),
      makeEntry("entry-2", "1.1.1.1", "app.local"),
      makeEntry("entry-3", "2.2.2.2", "app.local"),
      makeEntry("entry-4", "10.0.0.1", "sub.app.local", false),
    ];

    const flags = getEntryIssueFlagsMap(entries);
    expect(flags.get("entry-1")).toEqual({ duplicate: true, conflict: true });
    expect(flags.get("entry-2")).toEqual({ duplicate: true, conflict: true });
    expect(flags.get("entry-3")).toEqual({ duplicate: false, conflict: true });
    expect(flags.get("entry-4")).toEqual({ duplicate: false, conflict: false });

    const counts = computeFilterCounts(entries, flags);
    expect(counts).toEqual({
      all: 4,
      active: 3,
      disabled: 1,
      duplicates: 2,
      conflicts: 3,
    });

    expect(
      filterEntries(entries, "duplicates", "", flags).map((e) => e.id),
    ).toEqual(["entry-1", "entry-2"]);
    expect(
      filterEntries(entries, "conflicts", "", flags).map((e) => e.id),
    ).toEqual(["entry-1", "entry-2", "entry-3"]);
  });

  it("re-mints imported entry IDs strictly above existing max IDs when merging", () => {
    const current: HostsDocument = {
      nodes: [
        { kind: "comment", raw: "# Current" },
        makeEntry("entry-1", "127.0.0.1", "localhost"),
        makeEntry("entry-10", "10.0.0.1", "existing.local"),
      ],
    };
    const imported: HostsDocument = {
      nodes: [
        { kind: "comment", raw: "# Imported" },
        makeEntry("entry-1", "10.0.0.2", "alpha.local"),
        makeEntry("entry-2", "10.0.0.3", "beta.local"),
      ],
    };

    const merged = mergeImportedDocument(current, imported);
    const entryIds = merged.nodes
      .filter((n): n is HostEntry => n.kind === "entry")
      .map((e) => e.id);
    expect(entryIds).toEqual(["entry-1", "entry-10", "entry-11", "entry-12"]);
  });

  it("cycles sort state asc -> desc -> null and resets to asc on a new column", () => {
    const s1 = cycleSortState(null, "hostname");
    expect(s1).toEqual({ column: "hostname", direction: "asc" });

    const s2 = cycleSortState(s1, "hostname");
    expect(s2).toEqual({ column: "hostname", direction: "desc" });

    expect(cycleSortState(s2, "hostname")).toBeNull();
    expect(cycleSortState(s2, "ip")).toEqual({
      column: "ip",
      direction: "asc",
    });
  });

  it("sorts IPv4 numerically before IPv6, keeps empty comments last, and preserves file order when null", () => {
    const entries = [
      makeEntry("entry-1", "192.168.1.1", "z.local", false, null),
      makeEntry("entry-2", "10.0.0.10", "Beta.local", true, "zeta"),
      makeEntry("entry-3", "::1", "localhost", true, "  "),
      makeEntry("entry-4", "10.0.0.2", "alpha.local", true, "Alpha"),
    ];

    expect(sortEntries(entries, null).map((e) => e.id)).toEqual([
      "entry-1",
      "entry-2",
      "entry-3",
      "entry-4",
    ]);

    expect(
      sortEntries(entries, { column: "ip", direction: "asc" }).map((e) => e.ip),
    ).toEqual(["10.0.0.2", "10.0.0.10", "192.168.1.1", "::1"]);

    expect(
      sortEntries(entries, { column: "ip", direction: "desc" }).map(
        (e) => e.ip,
      ),
    ).toEqual(["::1", "192.168.1.1", "10.0.0.10", "10.0.0.2"]);

    expect(
      sortEntries(entries, { column: "hostname", direction: "asc" }).map(
        (e) => e.hostname,
      ),
    ).toEqual(["alpha.local", "Beta.local", "localhost", "z.local"]);

    expect(
      sortEntries(entries, { column: "status", direction: "asc" }).map(
        (e) => e.id,
      ),
    ).toEqual(["entry-2", "entry-3", "entry-4", "entry-1"]);

    expect(
      sortEntries(entries, { column: "comment", direction: "asc" }).map(
        (e) => e.id,
      ),
    ).toEqual(["entry-4", "entry-2", "entry-1", "entry-3"]);

    expect(
      sortEntries(entries, { column: "comment", direction: "desc" }).map(
        (e) => e.id,
      ),
    ).toEqual(["entry-2", "entry-4", "entry-1", "entry-3"]);
  });
});

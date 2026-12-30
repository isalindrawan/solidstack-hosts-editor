import { describe, expect, it } from "vitest";
import { validateCustomDnsServerInput } from "@/helpers/dnsValidation";
import {
  extractErrorMessage,
  isValidationSaveError,
} from "@/helpers/errorUtils";
import {
  documentsEqual,
  getLookupMetaKey,
  normalizeLineEndings,
} from "@/helpers/hostsDocument";
import {
  canonicalizeIp,
  isValidHostname,
  isValidIpv4,
  isValidIpv6,
  isValidPort,
} from "@/helpers/ipUtils";
import type { HostsDocument } from "@/types/hostsApi";

describe("ipUtils", () => {
  it("validates IPv4 addresses and rejects leading-zero octets", () => {
    expect(isValidIpv4("127.0.0.1")).toBe(true);
    expect(isValidIpv4("0.0.0.0")).toBe(true);
    expect(isValidIpv4("255.255.255.255")).toBe(true);
    expect(isValidIpv4("01.2.3.4")).toBe(false);
    expect(isValidIpv4("256.0.0.1")).toBe(false);
    expect(isValidIpv4("1.2.3")).toBe(false);
  });

  it("validates IPv6 addresses and canonicalizes IPv4-mapped addresses", () => {
    expect(isValidIpv6("2001:db8::1")).toBe(true);
    expect(isValidIpv6("::1")).toBe(true);
    expect(isValidIpv6("2001:::1")).toBe(false);
    expect(isValidIpv6("127.0.0.1")).toBe(false);
    expect(canonicalizeIp("::ffff:127.0.0.1")).toEqual({
      canonicalIp: "::ffff:127.0.0.1",
      family: "ipv6",
    });
  });

  it("validates ports and hostnames", () => {
    expect(isValidPort("53")).toBe(true);
    expect(isValidPort("65535")).toBe(true);
    expect(isValidPort("0")).toBe(false);
    expect(isValidPort("65536")).toBe(false);
    expect(isValidPort("abc")).toBe(false);

    expect(isValidHostname("dns.example.com")).toBe(true);
    expect(isValidHostname("dns.example.com.")).toBe(true);
    expect(isValidHostname("dns.example.com..")).toBe(false);
    expect(isValidHostname(".")).toBe(false);
  });
});

describe("validateCustomDnsServerInput", () => {
  it("accepts valid DoH and UDP/TCP endpoints", () => {
    expect(
      validateCustomDnsServerInput(
        "Cloudflare",
        "doh",
        "https://cloudflare-dns.com/dns-query",
      ),
    ).toBeNull();
    expect(
      validateCustomDnsServerInput(
        "IPv6 DoH",
        "doh",
        "https://[2606:4700:4700::1111]:443/dns-query",
      ),
    ).toBeNull();
    expect(
      validateCustomDnsServerInput("Quad9", "udp_tcp", "9.9.9.9"),
    ).toBeNull();
    expect(
      validateCustomDnsServerInput("Quad9 Port", "udp_tcp", "9.9.9.9:53"),
    ).toBeNull();
    expect(
      validateCustomDnsServerInput(
        "Cloudflare v6",
        "udp_tcp",
        "[2606:4700:4700::1111]:53",
      ),
    ).toBeNull();
  });

  it("rejects invalid DoH and UDP/TCP endpoints and out-of-range ports", () => {
    expect(validateCustomDnsServerInput("  ", "doh", "https://dns.example")).toBe(
      "Server name is required.",
    );
    expect(validateCustomDnsServerInput("Empty", "doh", "  ")).toBe(
      "Server endpoint is required.",
    );
    expect(
      validateCustomDnsServerInput("HTTP", "doh", "http://dns.example/dns-query"),
    ).toBe("DoH endpoint must be an HTTPS URL starting with https://.");
    expect(
      validateCustomDnsServerInput(
        "Bad DoH Port",
        "doh",
        "https://dns.example:70000/dns-query",
      ),
    ).toBe("Port must be between 1 and 65535.");
    expect(
      validateCustomDnsServerInput("Bad UDP Host", "udp_tcp", "not-an-ip"),
    ).toBe(
      "UDP/TCP endpoint must be a valid IPv4 or IPv6 address with optional :port (e.g. 1.1.1.1 or 1.1.1.1:53).",
    );
    expect(
      validateCustomDnsServerInput("Bad UDP Port", "udp_tcp", "1.1.1.1:0"),
    ).toBe("Port must be between 1 and 65535.");
    expect(
      validateCustomDnsServerInput(
        "Bad Bracketed v6 Port",
        "udp_tcp",
        "[::1]:99999",
      ),
    ).toBe("Port must be between 1 and 65535.");
  });
});

describe("errorUtils", () => {
  it("extracts messages from strings, Error instances, objects, and primitives", () => {
    expect(extractErrorMessage("boom")).toBe("boom");
    expect(extractErrorMessage(new Error("disk full"))).toBe("disk full");
    expect(extractErrorMessage({ kind: "io", message: "permission denied" })).toBe(
      "permission denied",
    );
    expect(extractErrorMessage(42)).toBe("42");
  });

  it("identifies validation SaveError payloads", () => {
    expect(
      isValidationSaveError({
        kind: "validation",
        errors: [{ entryId: "entry-1", field: "ip", message: "Invalid IP" }],
      }),
    ).toBe(true);
    expect(
      isValidationSaveError({ kind: "io", message: "failed" }),
    ).toBe(false);
    expect(isValidationSaveError(null)).toBe(false);
    expect(isValidationSaveError("validation")).toBe(false);
  });
});

describe("hostsDocument", () => {
  it("normalizes CRLF line endings to LF", () => {
    expect(normalizeLineEndings("127.0.0.1 localhost\r\n::1 localhost\r\n")).toBe(
      "127.0.0.1 localhost\n::1 localhost\n",
    );
  });

  it("builds stable lookup metadata keys", () => {
    expect(getLookupMetaKey("entry-1", "1.1.1.1", "example.com")).toBe(
      "entry-1:1.1.1.1:example.com",
    );
  });

  it("compares HostsDocument structures accurately", () => {
    const docA: HostsDocument = {
      nodes: [
        { kind: "comment", raw: "# header" },
        {
          kind: "entry",
          id: "entry-1",
          enabled: true,
          ip: "127.0.0.1",
          hostname: "localhost",
          comment: null,
        },
      ],
    };
    const docB: HostsDocument = {
      nodes: [
        { kind: "comment", raw: "# header" },
        {
          kind: "entry",
          id: "entry-1",
          enabled: true,
          ip: "127.0.0.1",
          hostname: "localhost",
          comment: null,
        },
      ],
    };
    const docC: HostsDocument = {
      nodes: [
        { kind: "comment", raw: "# header" },
        {
          kind: "entry",
          id: "entry-1",
          enabled: false,
          ip: "127.0.0.1",
          hostname: "localhost",
          comment: null,
        },
      ],
    };

    expect(documentsEqual(docA, docA)).toBe(true);
    expect(documentsEqual(docA, docB)).toBe(true);
    expect(documentsEqual(docA, docC)).toBe(false);
    expect(documentsEqual(docA, { nodes: [] })).toBe(false);
  });
});

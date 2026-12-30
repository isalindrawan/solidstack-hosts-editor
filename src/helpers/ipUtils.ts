import type { IpFamily } from "@/types/hostsApi";

const IPV4_REGEX = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const HEX_GROUP_REGEX = /^[0-9a-fA-F]{1,4}$/;
const HOSTNAME_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

// Parses a trimmed IPv4 string into dotted-quad canonical form, rejecting leading-zero or out-of-range octets.
export function parseIpv4Canonical(trimmed: string): string | null {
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

// Parses a trimmed IPv6 string (including IPv4-mapped forms) into RFC 5952 canonical lowercase notation.
export function parseIpv6Canonical(trimmed: string): string | null {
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

// Normalizes an IP string into its canonical representation and detected address family.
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

// Validates whether a string is a strict IPv4 address without leading-zero octets.
export function isValidIpv4(value: string): boolean {
  return parseIpv4Canonical(value) !== null;
}

// Validates whether a string is a well-formed IPv6 address.
export function isValidIpv6(value: string): boolean {
  return parseIpv6Canonical(value) !== null;
}

// Checks that a port string contains only digits and falls within the valid TCP/UDP port range 1–65535.
export function isValidPort(portStr: string): boolean {
  if (!/^\d+$/.test(portStr)) return false;
  const port = Number(portStr);
  return port >= 1 && port <= 65535;
}

// Validates a DNS hostname against RFC label length/character rules, permitting a single trailing dot.
export function isValidHostname(host: string): boolean {
  const clean = host.endsWith(".") ? host.slice(0, -1) : host;
  if (!clean || clean.length > 253) return false;
  const labels = clean.split(".");
  return labels.every((label) => HOSTNAME_LABEL_REGEX.test(label));
}

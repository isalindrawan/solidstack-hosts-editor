import {
  isValidHostname,
  isValidIpv4,
  isValidIpv6,
  isValidPort,
} from "@/helpers/ipUtils";
import type { DnsProtocol } from "@/types/dnsApi";

// Validates custom DNS server form inputs for DoH HTTPS URLs and UDP/TCP IP[:port] endpoints, returning an error message or null.
export function validateCustomDnsServerInput(
  name: string,
  protocol: DnsProtocol,
  endpoint: string,
): string | null {
  if (!name.trim()) {
    return "Server name is required.";
  }

  const trimmed = endpoint.trim();
  if (!trimmed) {
    return "Server endpoint is required.";
  }

  if (protocol === "doh") {
    if (!/^https:\/\//i.test(trimmed) || trimmed.length <= 8) {
      return "DoH endpoint must be an HTTPS URL starting with https://.";
    }
    if (/\s/.test(trimmed)) {
      return "DoH endpoint cannot contain spaces.";
    }
    const rest = trimmed.slice(8);
    const authority = rest.split(/[/?#]/)[0] ?? "";
    if (!authority || authority.includes("@")) {
      return "DoH endpoint must include a valid host.";
    }
    if (authority.startsWith("[")) {
      const closeIdx = authority.indexOf("]");
      if (closeIdx === -1) {
        return "Malformed IPv6 host in DoH endpoint.";
      }
      const ipv6 = authority.slice(1, closeIdx);
      if (!isValidIpv6(ipv6)) {
        return "Invalid IPv6 host in DoH endpoint.";
      }
      const remainder = authority.slice(closeIdx + 1);
      if (remainder) {
        if (!remainder.startsWith(":") || !isValidPort(remainder.slice(1))) {
          return "Port must be between 1 and 65535.";
        }
      }
      return null;
    }

    const colonIdx = authority.indexOf(":");
    let host = authority;
    if (colonIdx !== -1) {
      host = authority.slice(0, colonIdx);
      const portStr = authority.slice(colonIdx + 1);
      if (!isValidPort(portStr)) {
        return "Port must be between 1 and 65535.";
      }
    }
    if (!host || (!isValidIpv4(host) && !isValidHostname(host))) {
      return `Invalid host '${host}' in DoH endpoint.`;
    }
    return null;
  }

  if (trimmed.startsWith("[")) {
    const closeIdx = trimmed.indexOf("]");
    if (closeIdx === -1) {
      return "UDP/TCP endpoint must be a valid IPv4 or IPv6 address with optional :port.";
    }
    const ipv6 = trimmed.slice(1, closeIdx);
    if (!isValidIpv6(ipv6)) {
      return "UDP/TCP endpoint must be a valid IPv4 or IPv6 address with optional :port.";
    }
    const remainder = trimmed.slice(closeIdx + 1);
    if (
      remainder &&
      (!remainder.startsWith(":") || !isValidPort(remainder.slice(1)))
    ) {
      return "Port must be between 1 and 65535.";
    }
    return null;
  }

  if (isValidIpv4(trimmed) || isValidIpv6(trimmed)) {
    return null;
  }

  const colonIdx = trimmed.lastIndexOf(":");
  if (colonIdx !== -1) {
    const host = trimmed.slice(0, colonIdx);
    const portStr = trimmed.slice(colonIdx + 1);
    if (isValidIpv4(host)) {
      return isValidPort(portStr) ? null : "Port must be between 1 and 65535.";
    }
  }

  return "UDP/TCP endpoint must be a valid IPv4 or IPv6 address with optional :port (e.g. 1.1.1.1 or 1.1.1.1:53).";
}

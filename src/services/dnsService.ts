import { invoke } from "@tauri-apps/api/core";
import type {
  DnsFlushResult,
  DnsLookupResult,
  DnsServer,
} from "@/types/dnsApi";

/** Fetch the list of built-in DNS resolver presets from the backend. */
export function listDnsPresets(): Promise<DnsServer[]> {
  return invoke<DnsServer[]>("list_dns_presets");
}

/** Trigger an OS-level DNS cache flush via the backend command. */
export function flushDns(): Promise<DnsFlushResult> {
  return invoke<DnsFlushResult>("flush_dns");
}

/** Resolve IPv4 (A) records for a single URL or hostname using the given DNS server. */
export function lookupDnsSingle(
  input: string,
  server: DnsServer,
): Promise<DnsLookupResult> {
  return invoke<DnsLookupResult>("lookup_dns_single", { input, server });
}

/** Resolve IPv4 (A) records for multiple URLs or hostnames in one batch. */
export function lookupDnsBulk(
  inputs: string[],
  server: DnsServer,
): Promise<DnsLookupResult[]> {
  return invoke<DnsLookupResult[]>("lookup_dns_bulk", { inputs, server });
}

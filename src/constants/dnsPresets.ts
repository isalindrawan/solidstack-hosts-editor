import type { DnsServer } from "@/types/dnsApi";

export const DEFAULT_DNS_SERVER_ID = "cloudflare-doh";

export const BUILTIN_DNS_PRESETS: DnsServer[] = [
  {
    id: "cloudflare-doh",
    name: "Cloudflare (DoH)",
    protocol: "doh",
    endpoint: "https://cloudflare-dns.com/dns-query",
    builtin: true,
  },
  {
    id: "google-doh",
    name: "Google (DoH)",
    protocol: "doh",
    endpoint: "https://dns.google/dns-query",
    builtin: true,
  },
  {
    id: "quad9-doh",
    name: "Quad9 (DoH)",
    protocol: "doh",
    endpoint: "https://dns.quad9.net/dns-query",
    builtin: true,
  },
  {
    id: "adguard-doh",
    name: "AdGuard (DoH)",
    protocol: "doh",
    endpoint: "https://dns.adguard-dns.com/dns-query",
    builtin: true,
  },
  {
    id: "cloudflare-udp",
    name: "Cloudflare (UDP/TCP)",
    protocol: "udp_tcp",
    endpoint: "1.1.1.1:53",
    builtin: true,
  },
  {
    id: "google-udp",
    name: "Google (UDP/TCP)",
    protocol: "udp_tcp",
    endpoint: "8.8.8.8:53",
    builtin: true,
  },
  {
    id: "quad9-udp",
    name: "Quad9 (UDP/TCP)",
    protocol: "udp_tcp",
    endpoint: "9.9.9.9:53",
    builtin: true,
  },
  {
    id: "adguard-udp",
    name: "AdGuard (UDP/TCP)",
    protocol: "udp_tcp",
    endpoint: "94.140.14.14:53",
    builtin: true,
  },
];

import type { DnsServer } from "@/types/dnsApi";

export type ThemePreference = "system" | "light" | "dark";

export interface AppSettings {
  theme: ThemePreference;
  autoFlushDns: boolean;
  selectedDnsServerId?: string;
  customDnsServers?: DnsServer[];
}

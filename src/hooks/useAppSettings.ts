import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BUILTIN_DNS_PRESETS,
  DEFAULT_DNS_SERVER_ID,
} from "@/constants/dnsPresets";
import { extractErrorMessage } from "@/helpers/errorUtils";
import { resolveTheme } from "@/helpers/hostsDocument";
import { flushDns } from "@/services/dnsService";
import { saveSettings } from "@/services/settingsService";
import type { DnsServer } from "@/types/dnsApi";
import type { FeedbackBanner } from "@/types/editorState";
import type { AppSettings, ThemePreference } from "@/types/settingsApi";

export interface UseAppSettingsOptions {
  onStatusNotice: (notice: FeedbackBanner) => void;
}

export interface UseAppSettingsResult {
  themePreference: ThemePreference;
  resolvedTheme: "light" | "dark";
  autoFlushDns: boolean;
  flushingDns: boolean;
  builtinDnsServers: DnsServer[];
  customDnsServers: DnsServer[];
  selectedDnsServer: DnsServer;
  dohServers: DnsServer[];
  udpServers: DnsServer[];
  hydrateSettings: (
    settings: AppSettings | null,
    presets: DnsServer[] | null,
  ) => void;
  handleThemeChange: (nextTheme: ThemePreference) => Promise<void>;
  handleAutoFlushChange: (nextAutoFlush: boolean) => Promise<void>;
  handleDnsServerChange: (nextServerId: string) => Promise<void>;
  handleSaveCustomDnsServers: (
    nextCustomServers: DnsServer[],
  ) => Promise<string | null>;
  handleFlushDns: () => Promise<void>;
}

/** Persist settings to the backend store, ignoring storage errors so in-memory updates remain applied. */
async function persistSettings(next: AppSettings): Promise<void> {
  try {
    await saveSettings(next);
  } catch {
    // Setting still applies in-memory even if persisting settings fails.
  }
}

/** Manage theme preference, DNS server presets/custom list, auto-flush setting, and manual DNS flushing. */
export function useAppSettings({
  onStatusNotice,
}: UseAppSettingsOptions): UseAppSettingsResult {
  const [themePreference, setThemePreference] =
    useState<ThemePreference>("system");
  const [resolvedTheme, setResolvedTheme] = useState<"light" | "dark">(() =>
    resolveTheme("system"),
  );
  const [autoFlushDns, setAutoFlushDns] = useState(true);
  const [flushingDns, setFlushingDns] = useState(false);
  const [builtinDnsServers, setBuiltinDnsServers] =
    useState<DnsServer[]>(BUILTIN_DNS_PRESETS);
  const [customDnsServers, setCustomDnsServers] = useState<DnsServer[]>([]);
  const [selectedDnsServerId, setSelectedDnsServerId] = useState<string>(
    DEFAULT_DNS_SERVER_ID,
  );

  useEffect(() => {
    /** Apply the resolved theme to document attributes and dark-mode class. */
    const apply = () => {
      const next = resolveTheme(themePreference);
      setResolvedTheme(next);
      document.documentElement.dataset.theme = next;
      document.documentElement.classList.toggle("dark", next === "dark");
    };

    apply();

    if (themePreference !== "system") {
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [themePreference]);

  /** Hydrate built-in DNS presets, theme, auto-flush, custom DNS servers, and selected server from startup data. */
  const hydrateSettings = useCallback(
    (settings: AppSettings | null, presets: DnsServer[] | null) => {
      const loadedPresets =
        Array.isArray(presets) && presets.length > 0
          ? presets
          : BUILTIN_DNS_PRESETS;
      setBuiltinDnsServers(loadedPresets);

      if (settings) {
        setThemePreference(settings.theme);
        if (typeof settings.autoFlushDns === "boolean") {
          setAutoFlushDns(settings.autoFlushDns);
        }
        const loadedCustom = Array.isArray(settings.customDnsServers)
          ? settings.customDnsServers
          : [];
        setCustomDnsServers(loadedCustom);

        const requestedId = settings.selectedDnsServerId;
        const allServers = [...loadedPresets, ...loadedCustom];
        if (requestedId && allServers.some((s) => s.id === requestedId)) {
          setSelectedDnsServerId(requestedId);
        } else {
          setSelectedDnsServerId(DEFAULT_DNS_SERVER_ID);
        }
      }
    },
    [],
  );

  const dnsServers = useMemo(
    () => [...builtinDnsServers, ...customDnsServers],
    [builtinDnsServers, customDnsServers],
  );

  const selectedDnsServer = useMemo(
    () =>
      dnsServers.find((s) => s.id === selectedDnsServerId) ??
      dnsServers[0] ??
      BUILTIN_DNS_PRESETS[0],
    [dnsServers, selectedDnsServerId],
  );

  const dohServers = useMemo(
    () => builtinDnsServers.filter((s) => s.protocol === "doh"),
    [builtinDnsServers],
  );

  const udpServers = useMemo(
    () => builtinDnsServers.filter((s) => s.protocol === "udp_tcp"),
    [builtinDnsServers],
  );

  /** Update the theme preference in state and persist the updated settings. */
  async function handleThemeChange(nextTheme: ThemePreference) {
    setThemePreference(nextTheme);
    await persistSettings({
      theme: nextTheme,
      autoFlushDns,
      selectedDnsServerId,
      customDnsServers,
    });
  }

  /** Update the auto-flush DNS toggle in state and persist the updated settings. */
  async function handleAutoFlushChange(nextAutoFlush: boolean) {
    setAutoFlushDns(nextAutoFlush);
    await persistSettings({
      theme: themePreference,
      autoFlushDns: nextAutoFlush,
      selectedDnsServerId,
      customDnsServers,
    });
  }

  /** Update the active DNS server selection in state and persist the updated settings. */
  async function handleDnsServerChange(nextServerId: string) {
    setSelectedDnsServerId(nextServerId);
    await persistSettings({
      theme: themePreference,
      autoFlushDns,
      selectedDnsServerId: nextServerId,
      customDnsServers,
    });
  }

  /** Persist custom DNS servers and reconcile the selected server ID if the active one was removed. */
  async function handleSaveCustomDnsServers(
    nextCustomServers: DnsServer[],
  ): Promise<string | null> {
    const allNext = [...builtinDnsServers, ...nextCustomServers];
    const nextSelectedId = allNext.some((s) => s.id === selectedDnsServerId)
      ? selectedDnsServerId
      : DEFAULT_DNS_SERVER_ID;

    try {
      const saved = await saveSettings({
        theme: themePreference,
        autoFlushDns,
        selectedDnsServerId: nextSelectedId,
        customDnsServers: nextCustomServers,
      });
      setCustomDnsServers(saved?.customDnsServers ?? nextCustomServers);
      setSelectedDnsServerId(saved?.selectedDnsServerId ?? nextSelectedId);
      return null;
    } catch (err) {
      return extractErrorMessage(err);
    }
  }

  /** Trigger a manual OS DNS cache flush and report the outcome via the status notice callback. */
  async function handleFlushDns() {
    if (flushingDns) return;
    setFlushingDns(true);
    try {
      const result = await flushDns();
      onStatusNotice({
        kind: result.success ? "success" : "error",
        message: result.message,
      });
    } catch (err) {
      onStatusNotice({
        kind: "error",
        message: extractErrorMessage(err),
      });
    } finally {
      setFlushingDns(false);
    }
  }

  return {
    themePreference,
    resolvedTheme,
    autoFlushDns,
    flushingDns,
    builtinDnsServers,
    customDnsServers,
    selectedDnsServer,
    dohServers,
    udpServers,
    hydrateSettings,
    handleThemeChange,
    handleAutoFlushChange,
    handleDnsServerChange,
    handleSaveCustomDnsServers,
    handleFlushDns,
  };
}

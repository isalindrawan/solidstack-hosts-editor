import { invoke } from "@tauri-apps/api/core";
import type { AppSettings } from "@/types/settingsApi";

/** Load persisted application settings from the backend store. */
export function loadSettings(): Promise<AppSettings> {
  return invoke<AppSettings>("load_settings");
}

/** Persist updated application settings to the backend store. */
export function saveSettings(settings: AppSettings): Promise<AppSettings> {
  return invoke<AppSettings>("save_settings", { settings });
}

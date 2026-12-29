pub mod dns;
pub mod hosts;
pub mod service;
pub mod settings;

use crate::dns::{DnsLookupResult, DnsServer};
use crate::hosts::{HostsDocument, UpsertResult};
use crate::service::{AppService, LoadedHosts, SaveError, SavedHosts};
use crate::settings::AppSettings;
use std::path::PathBuf;
use tauri::State;

#[tauri::command]
fn load_hosts(path: Option<String>, state: State<'_, AppService>) -> Result<LoadedHosts, String> {
    state.load_hosts(path.map(PathBuf::from))
}

#[tauri::command]
fn save_hosts(
    path: String,
    document: HostsDocument,
    state: State<'_, AppService>,
) -> Result<SavedHosts, SaveError> {
    state.save_hosts(PathBuf::from(path), &document)
}

#[tauri::command]
fn upsert_host_entry(
    document: HostsDocument,
    ip: String,
    hostname: String,
    comment: Option<String>,
    state: State<'_, AppService>,
) -> Result<UpsertResult, String> {
    state.upsert_host_entry(document, ip, hostname, comment)
}

#[tauri::command]
fn load_settings(state: State<'_, AppService>) -> Result<AppSettings, String> {
    state.load_settings()
}

#[tauri::command]
fn save_settings(
    settings: AppSettings,
    state: State<'_, AppService>,
) -> Result<AppSettings, String> {
    state.save_settings(&settings)
}

#[tauri::command]
fn list_dns_presets(state: State<'_, AppService>) -> Vec<DnsServer> {
    state.list_dns_presets()
}

#[tauri::command]
async fn lookup_dns_single(
    input: String,
    server: DnsServer,
    state: State<'_, AppService>,
) -> Result<DnsLookupResult, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.lookup_dns_single(&input, &server))
        .await
        .map_err(|e| format!("DNS lookup task failed: {}", e))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppService::default_windows())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            load_hosts,
            save_hosts,
            upsert_host_entry,
            load_settings,
            save_settings,
            list_dns_presets,
            lookup_dns_single
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

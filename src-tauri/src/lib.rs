pub mod backup;
pub mod flusher;
pub mod hosts;
pub mod service;
pub mod settings;

use crate::backup::{BackupContent, BackupEntry};
use crate::flusher::DnsFlushResult;
use crate::hosts::{DedupPreview, HostsDocument, ParseRawResult, UpsertResult};
use crate::service::{AppService, LoadedHosts, RestoredBackup, SaveError, SavedHosts};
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
    flush_dns: Option<bool>,
    state: State<'_, AppService>,
) -> Result<SavedHosts, SaveError> {
    state.save_hosts(PathBuf::from(path), &document, flush_dns)
}

#[tauri::command]
fn list_backups(state: State<'_, AppService>) -> Result<Vec<BackupEntry>, String> {
    state.list_backups()
}

#[tauri::command]
fn read_backup(backup_id: String, state: State<'_, AppService>) -> Result<BackupContent, String> {
    state.read_backup(&backup_id)
}

#[tauri::command]
fn restore_backup(
    backup_id: String,
    state: State<'_, AppService>,
) -> Result<RestoredBackup, String> {
    state.restore_backup(&backup_id)
}

#[tauri::command]
fn flush_dns(state: State<'_, AppService>) -> DnsFlushResult {
    state.flush_dns()
}

#[tauri::command]
fn serialize_hosts(document: HostsDocument, state: State<'_, AppService>) -> String {
    state.serialize_hosts(&document)
}

#[tauri::command]
fn parse_raw_hosts(raw_text: String, state: State<'_, AppService>) -> ParseRawResult {
    state.parse_raw_hosts(&raw_text)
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
fn preview_deduplication(
    document: HostsDocument,
    state: State<'_, AppService>,
) -> DedupPreview {
    state.preview_deduplication(&document)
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppService::default_windows())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            load_hosts,
            save_hosts,
            serialize_hosts,
            parse_raw_hosts,
            list_backups,
            read_backup,
            restore_backup,
            flush_dns,
            upsert_host_entry,
            preview_deduplication,
            load_settings,
            save_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

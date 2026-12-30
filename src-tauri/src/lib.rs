pub mod backup;
pub mod dns;
pub mod flusher;
pub mod hosts;
pub mod service;
pub mod settings;

use crate::backup::{BackupContent, BackupEntry};
use crate::dns::{DnsLookupResult, DnsServer};
use crate::flusher::DnsFlushResult;
use crate::hosts::{
    ConflictResolutionChoice, ConflictsPreview, DedupPreview, DuplicatesPreview, HostsDocument,
    ParseRawResult, ResolveConflictsResult, UpsertResult,
};
use crate::service::{
    AppService, ImportHostsPreview, LoadedHosts, RestoredBackup, SaveError, SavedHosts,
};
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
fn export_hosts(
    path: String,
    document: HostsDocument,
    state: State<'_, AppService>,
) -> Result<String, SaveError> {
    state.export_hosts(PathBuf::from(path), &document)
}

#[tauri::command]
fn create_backup(path: String, state: State<'_, AppService>) -> Result<BackupEntry, String> {
    state.create_manual_backup(PathBuf::from(path))
}

#[tauri::command]
fn read_hosts_for_import(
    path: String,
    state: State<'_, AppService>,
) -> Result<ImportHostsPreview, String> {
    state.read_hosts_for_import(PathBuf::from(path))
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
fn preview_duplicates(
    document: HostsDocument,
    state: State<'_, AppService>,
) -> DuplicatesPreview {
    state.preview_duplicates(&document)
}

#[tauri::command]
fn preview_conflicts(
    document: HostsDocument,
    state: State<'_, AppService>,
) -> ConflictsPreview {
    state.preview_conflicts(&document)
}

#[tauri::command]
fn resolve_conflicts(
    document: HostsDocument,
    choices: Vec<ConflictResolutionChoice>,
    state: State<'_, AppService>,
) -> ResolveConflictsResult {
    state.resolve_conflicts(&document, &choices)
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

#[tauri::command]
async fn lookup_dns_bulk(
    inputs: Vec<String>,
    server: DnsServer,
    state: State<'_, AppService>,
) -> Result<Vec<DnsLookupResult>, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.lookup_dns_bulk(inputs, &server))
        .await
        .map_err(|e| format!("Bulk DNS lookup task failed: {}", e))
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
            export_hosts,
            create_backup,
            read_hosts_for_import,
            serialize_hosts,
            parse_raw_hosts,
            list_backups,
            read_backup,
            restore_backup,
            flush_dns,
            upsert_host_entry,
            preview_deduplication,
            preview_duplicates,
            preview_conflicts,
            resolve_conflicts,
            load_settings,
            save_settings,
            list_dns_presets,
            lookup_dns_single,
            lookup_dns_bulk
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

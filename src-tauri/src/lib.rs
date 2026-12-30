pub mod backup;
pub mod dns;
pub mod flusher;
pub mod hosts;
pub mod service;
pub mod settings;

use crate::backup::{BackupContent, BackupEntry};
use crate::dns::{DnsLookupResult, DnsServer, builtin_dns_servers};
use crate::flusher::DnsFlushResult;
use crate::hosts::{
    ConflictResolutionChoice, ConflictsPreview, DuplicatesPreview, HostsDocument, ParseRawResult,
    ResolveConflictsResult, UpsertResult, parse_raw_hosts as parse_raw_hosts_doc,
    preview_conflicts as preview_host_conflicts, preview_duplicates as preview_host_duplicates,
    resolve_conflicts as resolve_host_conflicts, serialize_hosts as serialize_hosts_doc,
    upsert_entry,
};
use crate::service::{
    AppService, ImportHostsPreview, LoadedHosts, RestoredBackup, SaveError, SavedHosts,
};
use crate::settings::AppSettings;
use std::path::PathBuf;
use tauri::State;

#[tauri::command]
async fn load_hosts(
    path: Option<String>,
    state: State<'_, AppService>,
) -> Result<LoadedHosts, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.load_hosts(path.map(PathBuf::from)))
        .await
        .map_err(|e| format!("Load hosts task failed: {e}"))?
}

#[tauri::command]
async fn save_hosts(
    path: String,
    document: HostsDocument,
    flush_dns: Option<bool>,
    state: State<'_, AppService>,
) -> Result<SavedHosts, SaveError> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        service.save_hosts(PathBuf::from(path), &document, flush_dns)
    })
    .await
    .map_err(|e| SaveError::Io {
        message: format!("Save hosts task failed: {e}"),
    })?
}

#[tauri::command]
async fn export_hosts(
    path: String,
    document: HostsDocument,
    state: State<'_, AppService>,
) -> Result<String, SaveError> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        service.export_hosts(PathBuf::from(path), &document)
    })
    .await
    .map_err(|e| SaveError::Io {
        message: format!("Export hosts task failed: {e}"),
    })?
}

#[tauri::command]
async fn create_backup(path: String, state: State<'_, AppService>) -> Result<BackupEntry, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.create_manual_backup(PathBuf::from(path)))
        .await
        .map_err(|e| format!("Create backup task failed: {e}"))?
}

#[tauri::command]
async fn read_hosts_for_import(
    path: String,
    state: State<'_, AppService>,
) -> Result<ImportHostsPreview, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.read_hosts_for_import(PathBuf::from(path)))
        .await
        .map_err(|e| format!("Read import hosts task failed: {e}"))?
}

#[tauri::command]
async fn list_backups(state: State<'_, AppService>) -> Result<Vec<BackupEntry>, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.list_backups())
        .await
        .map_err(|e| format!("List backups task failed: {e}"))?
}

#[tauri::command]
async fn read_backup(
    backup_id: String,
    state: State<'_, AppService>,
) -> Result<BackupContent, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.read_backup(&backup_id))
        .await
        .map_err(|e| format!("Read backup task failed: {e}"))?
}

#[tauri::command]
async fn restore_backup(
    backup_id: String,
    state: State<'_, AppService>,
) -> Result<RestoredBackup, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.restore_backup(&backup_id))
        .await
        .map_err(|e| format!("Restore backup task failed: {e}"))?
}

#[tauri::command]
async fn flush_dns(state: State<'_, AppService>) -> Result<DnsFlushResult, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.flush_dns())
        .await
        .map_err(|e| format!("DNS flush task failed: {e}"))
}

#[tauri::command]
fn serialize_hosts(document: HostsDocument) -> String {
    serialize_hosts_doc(&document)
}

#[tauri::command]
fn parse_raw_hosts(raw_text: String) -> ParseRawResult {
    parse_raw_hosts_doc(&raw_text)
}

#[tauri::command]
fn upsert_host_entry(
    document: HostsDocument,
    ip: String,
    hostname: String,
    comment: Option<String>,
) -> Result<UpsertResult, String> {
    upsert_entry(document, &ip, &hostname, comment.as_deref())
}

#[tauri::command]
fn preview_duplicates(document: HostsDocument) -> DuplicatesPreview {
    preview_host_duplicates(&document)
}

#[tauri::command]
fn preview_conflicts(document: HostsDocument) -> ConflictsPreview {
    preview_host_conflicts(&document)
}

#[tauri::command]
fn resolve_conflicts(
    document: HostsDocument,
    choices: Vec<ConflictResolutionChoice>,
) -> ResolveConflictsResult {
    resolve_host_conflicts(&document, &choices)
}

#[tauri::command]
async fn load_settings(state: State<'_, AppService>) -> Result<AppSettings, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.load_settings())
        .await
        .map_err(|e| format!("Load settings task failed: {e}"))?
}

#[tauri::command]
async fn save_settings(
    settings: AppSettings,
    state: State<'_, AppService>,
) -> Result<AppSettings, String> {
    let service = state.inner().clone();
    tauri::async_runtime::spawn_blocking(move || service.save_settings(&settings))
        .await
        .map_err(|e| format!("Save settings task failed: {e}"))?
}

#[tauri::command]
fn list_dns_presets() -> Vec<DnsServer> {
    builtin_dns_servers()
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
        .map_err(|e| format!("DNS lookup task failed: {e}"))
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
        .map_err(|e| format!("Bulk DNS lookup task failed: {e}"))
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

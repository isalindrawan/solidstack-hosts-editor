use crate::backup::{BackupContent, BackupEntry, BackupManager};
use crate::dns::{
    builtin_dns_servers, extract_hostname_from_input, validate_custom_dns_server, DnsLookupResult,
    DnsResolver, DnsServer, NativeDnsResolver, DEFAULT_DNS_SERVER_ID,
};
use crate::flusher::{DnsFlushResult, DnsFlusher, WindowsDnsFlusher};
use crate::hosts::{
    parse_hosts, parse_hosts_for_import, parse_raw_hosts, preview_conflicts,
    preview_deduplication, preview_duplicates, resolve_conflicts, serialize_hosts, upsert_entry,
    validate_document, ConflictResolutionChoice, ConflictsPreview, DedupPreview, DuplicatesPreview,
    HostsDocument, HostsNode, ParseRawResult, RawSyntaxError, ResolveConflictsResult, UpsertResult,
    ValidationError,
};
use crate::settings::AppSettings;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

const MAX_BULK_DNS_CONCURRENCY: usize = 8;
static TEMP_FILE_COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LoadedHosts {
    pub path: String,
    pub is_system_hosts: bool,
    pub document: HostsDocument,
    pub raw_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SavedHosts {
    pub path: String,
    pub is_system_hosts: bool,
    pub raw_text: String,
    pub backup: Option<BackupEntry>,
    pub flush_result: Option<DnsFlushResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RestoredBackup {
    pub path: String,
    pub is_system_hosts: bool,
    pub document: HostsDocument,
    pub raw_text: String,
    pub backup_id: String,
    pub flush_result: Option<DnsFlushResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportHostsPreview {
    pub path: String,
    pub document: HostsDocument,
    pub entry_count: usize,
    pub errors: Vec<RawSyntaxError>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SaveError {
    Validation { errors: Vec<ValidationError> },
    Io { message: String },
}

#[derive(Clone)]
pub struct AppService {
    system_hosts_path: PathBuf,
    app_data_dir: PathBuf,
    flusher: Arc<dyn DnsFlusher>,
    dns_resolver: Arc<dyn DnsResolver>,
}

impl AppService {
    pub fn new(system_hosts_path: PathBuf, app_data_dir: PathBuf) -> Self {
        Self {
            system_hosts_path,
            app_data_dir,
            flusher: Arc::new(WindowsDnsFlusher),
            dns_resolver: Arc::new(NativeDnsResolver::default()),
        }
    }

    pub fn with_flusher(
        system_hosts_path: PathBuf,
        app_data_dir: PathBuf,
        flusher: Arc<dyn DnsFlusher>,
    ) -> Self {
        Self {
            system_hosts_path,
            app_data_dir,
            flusher,
            dns_resolver: Arc::new(NativeDnsResolver::default()),
        }
    }

    pub fn with_dns_resolver(
        system_hosts_path: PathBuf,
        app_data_dir: PathBuf,
        dns_resolver: Arc<dyn DnsResolver>,
    ) -> Self {
        Self {
            system_hosts_path,
            app_data_dir,
            flusher: Arc::new(WindowsDnsFlusher),
            dns_resolver,
        }
    }

    pub fn default_windows() -> Self {
        let system_root = std::env::var_os("SystemRoot")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
        let system_hosts_path = system_root.join("System32").join("drivers").join("etc").join("hosts");

        let app_data_dir = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
            .join("host-editor");

        Self::new(system_hosts_path, app_data_dir)
    }

    pub fn load_hosts(&self, path: Option<PathBuf>) -> Result<LoadedHosts, String> {
        let target = path.unwrap_or_else(|| self.system_hosts_path.clone());
        let raw_text = fs::read_to_string(&target)
            .map_err(|e| format!("Failed to read hosts file '{}': {}", target.display(), e))?;
        let document = parse_hosts(&raw_text);
        let is_system_hosts = paths_match(&target, &self.system_hosts_path);

        Ok(LoadedHosts {
            path: target.to_string_lossy().into_owned(),
            is_system_hosts,
            document,
            raw_text,
        })
    }

    pub fn save_hosts(
        &self,
        path: PathBuf,
        document: &HostsDocument,
        flush_dns: Option<bool>,
    ) -> Result<SavedHosts, SaveError> {
        let errors = validate_document(document);
        if !errors.is_empty() {
            return Err(SaveError::Validation { errors });
        }

        let backup = self
            .backup_manager()
            .create_backup(&path)
            .map_err(|message| SaveError::Io { message })?;

        let raw_text = serialize_hosts(document);
        write_file_safely(&path, raw_text.as_bytes()).map_err(|e| SaveError::Io {
            message: format!("Failed to save hosts file '{}': {}", path.display(), e),
        })?;

        let is_system_hosts = paths_match(&path, &self.system_hosts_path);
        let should_flush = is_system_hosts
            && flush_dns.unwrap_or_else(|| {
                self.load_settings()
                    .map(|s| s.auto_flush_dns)
                    .unwrap_or(true)
            });

        let flush_result = if should_flush {
            Some(self.flush_dns())
        } else {
            None
        };

        Ok(SavedHosts {
            path: path.to_string_lossy().into_owned(),
            is_system_hosts,
            raw_text,
            backup,
            flush_result,
        })
    }

    pub fn serialize_hosts(&self, document: &HostsDocument) -> String {
        serialize_hosts(document)
    }

    pub fn parse_raw_hosts(&self, raw_text: &str) -> ParseRawResult {
        parse_raw_hosts(raw_text)
    }

    pub fn export_hosts(
        &self,
        path: PathBuf,
        document: &HostsDocument,
    ) -> Result<String, SaveError> {
        let errors = validate_document(document);
        if !errors.is_empty() {
            return Err(SaveError::Validation { errors });
        }

        let raw_text = serialize_hosts(document);
        write_file_safely(&path, raw_text.as_bytes()).map_err(|e| SaveError::Io {
            message: format!("Failed to export hosts file '{}': {}", path.display(), e),
        })?;

        Ok(path.to_string_lossy().into_owned())
    }

    pub fn create_manual_backup(&self, path: PathBuf) -> Result<BackupEntry, String> {
        match self.backup_manager().create_backup(&path)? {
            Some(entry) => Ok(entry),
            None => Err(format!(
                "Cannot back up '{}': file does not exist.",
                path.display()
            )),
        }
    }

    pub fn read_hosts_for_import(&self, path: PathBuf) -> Result<ImportHostsPreview, String> {
        let raw_text = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read import file '{}': {}", path.display(), e))?;
        let parsed = parse_hosts_for_import(&raw_text);
        let entry_count = parsed
            .document
            .nodes
            .iter()
            .filter(|node| matches!(node, HostsNode::Entry(_)))
            .count();

        Ok(ImportHostsPreview {
            path: path.to_string_lossy().into_owned(),
            document: parsed.document,
            entry_count,
            errors: parsed.errors,
        })
    }

    pub fn list_backups(&self) -> Result<Vec<BackupEntry>, String> {
        self.backup_manager().list_backups()
    }

    pub fn read_backup(&self, backup_id: &str) -> Result<BackupContent, String> {
        self.backup_manager().read_backup(backup_id)
    }

    pub fn restore_backup(&self, backup_id: &str) -> Result<RestoredBackup, String> {
        let content = self.backup_manager().read_backup(backup_id)?;
        let target_path = if content.backup.source_path.is_empty() {
            self.system_hosts_path.clone()
        } else {
            PathBuf::from(&content.backup.source_path)
        };

        // Back up current on-disk file before overwriting so restore is reversible.
        self.backup_manager().create_backup(&target_path)?;

        write_file_safely(&target_path, content.raw_text.as_bytes()).map_err(|e| {
            format!(
                "Failed to restore backup '{}' to '{}': {}",
                backup_id,
                target_path.display(),
                e
            )
        })?;

        let is_system_hosts = paths_match(&target_path, &self.system_hosts_path);
        let auto_flush = self
            .load_settings()
            .map(|s| s.auto_flush_dns)
            .unwrap_or(true);
        let flush_result = if is_system_hosts && auto_flush {
            Some(self.flush_dns())
        } else {
            None
        };

        let document = parse_hosts(&content.raw_text);
        Ok(RestoredBackup {
            path: target_path.to_string_lossy().into_owned(),
            is_system_hosts,
            document,
            raw_text: content.raw_text,
            backup_id: content.backup.id,
            flush_result,
        })
    }

    pub fn flush_dns(&self) -> DnsFlushResult {
        match self.flusher.flush_dns() {
            Ok(message) => DnsFlushResult {
                success: true,
                message,
            },
            Err(message) => DnsFlushResult {
                success: false,
                message,
            },
        }
    }

    pub fn upsert_host_entry(
        &self,
        document: HostsDocument,
        ip: String,
        hostname: String,
        comment: Option<String>,
    ) -> Result<UpsertResult, String> {
        upsert_entry(document, &ip, &hostname, comment.as_deref())
    }

    pub fn preview_deduplication(&self, document: &HostsDocument) -> DedupPreview {
        preview_deduplication(document)
    }

    pub fn preview_duplicates(&self, document: &HostsDocument) -> DuplicatesPreview {
        preview_duplicates(document)
    }

    pub fn preview_conflicts(&self, document: &HostsDocument) -> ConflictsPreview {
        preview_conflicts(document)
    }

    pub fn resolve_conflicts(
        &self,
        document: &HostsDocument,
        choices: &[ConflictResolutionChoice],
    ) -> ResolveConflictsResult {
        resolve_conflicts(document, choices)
    }

    pub fn list_dns_presets(&self) -> Vec<DnsServer> {
        builtin_dns_servers()
    }

    fn resolve_authoritative_server(server: &DnsServer) -> Result<DnsServer, String> {
        if let Some(preset) = builtin_dns_servers()
            .into_iter()
            .find(|preset| preset.id == server.id)
        {
            return Ok(preset);
        }

        let mut custom = server.clone();
        custom.builtin = false;
        validate_custom_dns_server(&custom)?;
        Ok(custom)
    }

    pub fn lookup_dns_single(&self, input: &str, server: &DnsServer) -> DnsLookupResult {
        let resolved_server = match Self::resolve_authoritative_server(server) {
            Ok(s) => s,
            Err(err) => {
                return DnsLookupResult {
                    input: input.to_string(),
                    hostname: String::new(),
                    records: Vec::new(),
                    server_id: server.id.clone(),
                    server_name: server.name.clone(),
                    error: Some(err),
                };
            }
        };

        let hostname = match extract_hostname_from_input(input) {
            Ok(h) => h,
            Err(err) => {
                return DnsLookupResult {
                    input: input.to_string(),
                    hostname: String::new(),
                    records: Vec::new(),
                    server_id: resolved_server.id.clone(),
                    server_name: resolved_server.name.clone(),
                    error: Some(err),
                };
            }
        };

        self.resolve_hostname(input, hostname, &resolved_server)
    }

    pub fn lookup_dns_bulk(&self, inputs: Vec<String>, server: &DnsServer) -> Vec<DnsLookupResult> {
        let resolved_server = Self::resolve_authoritative_server(server);

        let mut results: Vec<Option<DnsLookupResult>> = Vec::new();
        let mut to_resolve: Vec<(usize, String, String)> = Vec::new();
        let mut seen_hostnames: HashSet<String> = HashSet::new();

        let active_server = match resolved_server {
            Ok(s) => s,
            Err(err) => {
                return inputs
                    .into_iter()
                    .filter(|input| !input.trim().is_empty())
                    .map(|input| DnsLookupResult {
                        input,
                        hostname: String::new(),
                        records: Vec::new(),
                        server_id: server.id.clone(),
                        server_name: server.name.clone(),
                        error: Some(err.clone()),
                    })
                    .collect();
            }
        };

        for input in inputs {
            if input.trim().is_empty() {
                continue;
            }
            match extract_hostname_from_input(&input) {
                Ok(hostname) => {
                    if !seen_hostnames.insert(hostname.clone()) {
                        continue;
                    }
                    let slot = results.len();
                    results.push(None);
                    to_resolve.push((slot, input, hostname));
                }
                Err(err) => {
                    results.push(Some(DnsLookupResult {
                        input,
                        hostname: String::new(),
                        records: Vec::new(),
                        server_id: active_server.id.clone(),
                        server_name: active_server.name.clone(),
                        error: Some(err),
                    }));
                }
            }
        }

        if !to_resolve.is_empty() {
            let worker_count = to_resolve.len().min(MAX_BULK_DNS_CONCURRENCY);
            let next_idx = AtomicUsize::new(0);
            let results_lock = Mutex::new(results);
            let to_resolve_ref = &to_resolve;
            let active_server_ref = &active_server;

            std::thread::scope(|scope| {
                for _ in 0..worker_count {
                    scope.spawn(|| loop {
                        let idx = next_idx.fetch_add(1, Ordering::Relaxed);
                        if idx >= to_resolve_ref.len() {
                            break;
                        }
                        let (slot, ref input, ref hostname) = to_resolve_ref[idx];
                        let lookup =
                            self.resolve_hostname(input, hostname.clone(), active_server_ref);
                        results_lock.lock().unwrap()[slot] = Some(lookup);
                    });
                }
            });

            results = results_lock.into_inner().unwrap();
        }

        results.into_iter().flatten().collect()
    }

    fn resolve_hostname(
        &self,
        input: &str,
        hostname: String,
        server: &DnsServer,
    ) -> DnsLookupResult {
        match self.dns_resolver.resolve_a(&hostname, server) {
            Ok(records) if records.is_empty() => DnsLookupResult {
                input: input.to_string(),
                hostname,
                records: Vec::new(),
                server_id: server.id.clone(),
                server_name: server.name.clone(),
                error: Some("No IPv4 (A) records found for this hostname.".to_string()),
            },
            Ok(records) => DnsLookupResult {
                input: input.to_string(),
                hostname,
                records,
                server_id: server.id.clone(),
                server_name: server.name.clone(),
                error: None,
            },
            Err(err) => DnsLookupResult {
                input: input.to_string(),
                hostname,
                records: Vec::new(),
                server_id: server.id.clone(),
                server_name: server.name.clone(),
                error: Some(err),
            },
        }
    }

    pub fn load_settings(&self) -> Result<AppSettings, String> {
        let settings_path = self.settings_path();
        if !settings_path.exists() {
            return Ok(AppSettings::default());
        }
        let raw = fs::read_to_string(&settings_path)
            .map_err(|e| format!("Failed to read settings: {}", e))?;
        let mut settings: AppSettings =
            serde_json::from_str(&raw).map_err(|e| format!("Failed to parse settings: {}", e))?;

        let valid_selected = builtin_dns_servers()
            .iter()
            .chain(settings.custom_dns_servers.iter())
            .any(|s| s.id == settings.selected_dns_server_id);
        if !valid_selected {
            settings.selected_dns_server_id = DEFAULT_DNS_SERVER_ID.to_string();
        }

        Ok(settings)
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<AppSettings, String> {
        let mut normalized = settings.clone();
        let builtin_ids: HashSet<String> = builtin_dns_servers()
            .into_iter()
            .map(|s| s.id)
            .collect();
        let mut custom_ids = HashSet::new();

        for server in &mut normalized.custom_dns_servers {
            server.id = server.id.trim().to_string();
            server.name = server.name.trim().to_string();
            server.endpoint = server.endpoint.trim().to_string();
            server.builtin = false;

            if server.id.is_empty() {
                return Err("Custom DNS server ID is required.".to_string());
            }
            if builtin_ids.contains(&server.id) {
                return Err(format!(
                    "Custom DNS server ID '{}' conflicts with a built-in preset.",
                    server.id
                ));
            }
            if !custom_ids.insert(server.id.clone()) {
                return Err(format!("Duplicate custom DNS server ID '{}'.", server.id));
            }
            validate_custom_dns_server(server)?;
        }

        if !builtin_ids.contains(&normalized.selected_dns_server_id)
            && !custom_ids.contains(&normalized.selected_dns_server_id)
        {
            normalized.selected_dns_server_id = DEFAULT_DNS_SERVER_ID.to_string();
        }

        fs::create_dir_all(&self.app_data_dir)
            .map_err(|e| format!("Failed to create settings directory: {}", e))?;
        let json = serde_json::to_string_pretty(&normalized)
            .map_err(|e| format!("Failed to serialize settings: {}", e))?;
        fs::write(self.settings_path(), json)
            .map_err(|e| format!("Failed to write settings: {}", e))?;
        Ok(normalized)
    }

    fn settings_path(&self) -> PathBuf {
        self.app_data_dir.join("settings.json")
    }

    fn backup_manager(&self) -> BackupManager {
        BackupManager::new(self.app_data_dir.join("backups"))
    }
}

fn write_file_safely(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        let temp_name = format!(
            ".hosts.tmp-{}-{}",
            std::process::id(),
            TEMP_FILE_COUNTER.fetch_add(1, Ordering::Relaxed)
        );
        let temp_path = parent.join(temp_name);

        let atomic_attempt = (|| -> std::io::Result<()> {
            let mut file = File::create(&temp_path)?;
            file.write_all(bytes)?;
            file.sync_all()?;
            drop(file);
            fs::rename(&temp_path, path)
        })();

        if atomic_attempt.is_ok() {
            return Ok(());
        }

        let _ = fs::remove_file(&temp_path);
    }

    fs::write(path, bytes)
}

fn paths_match(a: &Path, b: &Path) -> bool {
    #[cfg(windows)]
    {
        a.to_string_lossy()
            .eq_ignore_ascii_case(&b.to_string_lossy())
    }
    #[cfg(not(windows))]
    {
        a == b
    }
}

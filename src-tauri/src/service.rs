use crate::hosts::{
    parse_hosts, parse_raw_hosts, preview_deduplication, serialize_hosts, upsert_entry,
    validate_document, DedupPreview, HostsDocument, ParseRawResult, UpsertResult, ValidationError,
};
use crate::settings::AppSettings;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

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
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SaveError {
    Validation { errors: Vec<ValidationError> },
    Io { message: String },
}

#[derive(Debug, Clone)]
pub struct AppService {
    system_hosts_path: PathBuf,
    app_data_dir: PathBuf,
}

impl AppService {
    pub fn new(system_hosts_path: PathBuf, app_data_dir: PathBuf) -> Self {
        Self {
            system_hosts_path,
            app_data_dir,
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
    ) -> Result<SavedHosts, SaveError> {
        let errors = validate_document(document);
        if !errors.is_empty() {
            return Err(SaveError::Validation { errors });
        }

        let raw_text = serialize_hosts(document);
        write_file_safely(&path, raw_text.as_bytes()).map_err(|e| SaveError::Io {
            message: format!("Failed to save hosts file '{}': {}", path.display(), e),
        })?;

        Ok(SavedHosts {
            path: path.to_string_lossy().into_owned(),
            is_system_hosts: paths_match(&path, &self.system_hosts_path),
            raw_text,
        })
    }

    pub fn serialize_hosts(&self, document: &HostsDocument) -> String {
        serialize_hosts(document)
    }

    pub fn parse_raw_hosts(&self, raw_text: &str) -> ParseRawResult {
        parse_raw_hosts(raw_text)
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

    pub fn load_settings(&self) -> Result<AppSettings, String> {
        let settings_path = self.settings_path();
        if !settings_path.exists() {
            return Ok(AppSettings::default());
        }
        let raw = fs::read_to_string(&settings_path)
            .map_err(|e| format!("Failed to read settings: {}", e))?;
        serde_json::from_str(&raw).map_err(|e| format!("Failed to parse settings: {}", e))
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<AppSettings, String> {
        fs::create_dir_all(&self.app_data_dir)
            .map_err(|e| format!("Failed to create settings directory: {}", e))?;
        let json = serde_json::to_string_pretty(settings)
            .map_err(|e| format!("Failed to serialize settings: {}", e))?;
        fs::write(self.settings_path(), json)
            .map_err(|e| format!("Failed to write settings: {}", e))?;
        Ok(settings.clone())
    }

    fn settings_path(&self) -> PathBuf {
        self.app_data_dir.join("settings.json")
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

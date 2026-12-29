use crate::hosts::{parse_hosts, upsert_entry, HostsDocument, UpsertResult};
use crate::settings::AppSettings;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct LoadedHosts {
    pub path: String,
    pub is_system_hosts: bool,
    pub document: HostsDocument,
    pub raw_text: String,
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

    pub fn upsert_host_entry(
        &self,
        document: HostsDocument,
        ip: String,
        hostname: String,
        comment: Option<String>,
    ) -> Result<UpsertResult, String> {
        upsert_entry(document, &ip, &hostname, comment.as_deref())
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

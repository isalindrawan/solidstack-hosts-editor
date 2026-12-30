use crate::service::read_text_file_lossy;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub const MAX_BACKUPS: usize = 20;

static BACKUP_SEQUENCE: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupEntry {
    pub id: String,
    pub filename: String,
    pub source_path: String,
    pub created_at: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BackupContent {
    pub backup: BackupEntry,
    pub raw_text: String,
}

#[derive(Debug, Clone)]
pub struct BackupManager {
    backups_dir: PathBuf,
}

impl BackupManager {
    pub fn new(backups_dir: PathBuf) -> Self {
        Self { backups_dir }
    }

    pub fn create_backup(&self, source_path: &Path) -> Result<Option<BackupEntry>, String> {
        if !source_path.exists() {
            return Ok(None);
        }

        fs::create_dir_all(&self.backups_dir)
            .map_err(|e| format!("Failed to create backups directory: {}", e))?;

        let (file_stamp, iso_stamp) = format_utc_now();
        let seq = BACKUP_SEQUENCE.fetch_add(1, Ordering::Relaxed) % 10_000;
        let id = format!("hosts-{file_stamp}-{seq:04}");
        let filename = format!("{id}.bak");
        let bak_path = self.backups_dir.join(&filename);
        let meta_path = self.meta_path(&id);

        let size_bytes = fs::copy(source_path, &bak_path).map_err(|e| {
            format!(
                "Failed to back up '{}' to '{}': {}",
                source_path.display(),
                bak_path.display(),
                e
            )
        })?;

        let entry = BackupEntry {
            id,
            filename,
            source_path: source_path.to_string_lossy().into_owned(),
            created_at: iso_stamp,
            size_bytes,
        };

        let meta_json = serde_json::to_string_pretty(&entry).map_err(|e| {
            let _ = fs::remove_file(&bak_path);
            format!("Failed to serialize backup metadata: {}", e)
        })?;
        fs::write(&meta_path, meta_json).map_err(|e| {
            let _ = fs::remove_file(&bak_path);
            format!("Failed to write backup metadata: {}", e)
        })?;

        self.prune_old_backups()?;
        Ok(Some(entry))
    }

    pub fn list_backups(&self) -> Result<Vec<BackupEntry>, String> {
        if !self.backups_dir.exists() {
            return Ok(Vec::new());
        }

        let dir_entries = fs::read_dir(&self.backups_dir)
            .map_err(|e| format!("Failed to read backups directory: {}", e))?;

        let mut backups = Vec::new();
        for item in dir_entries {
            let item = match item {
                Ok(i) => i,
                Err(_) => continue,
            };
            let path = item.path();
            if path.extension().and_then(|e| e.to_str()) != Some("bak") {
                continue;
            }
            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
                continue;
            };
            if !is_valid_backup_id(stem) {
                continue;
            }
            backups.push(self.load_entry(stem, &path));
        }

        backups.sort_by(|a, b| b.id.cmp(&a.id));
        Ok(backups)
    }

    pub fn read_backup(&self, backup_id: &str) -> Result<BackupContent, String> {
        validate_backup_id(backup_id)?;
        let bak_path = self.bak_path(backup_id);
        if !bak_path.exists() {
            return Err(format!("Backup '{}' was not found.", backup_id));
        }

        let raw_text = read_text_file_lossy(&bak_path)
            .map_err(|e| format!("Failed to read backup '{}': {}", backup_id, e))?;
        let backup = self.load_entry(backup_id, &bak_path);

        Ok(BackupContent { backup, raw_text })
    }

    fn prune_old_backups(&self) -> Result<(), String> {
        let backups = self.list_backups()?;
        if backups.len() <= MAX_BACKUPS {
            return Ok(());
        }

        for stale in &backups[MAX_BACKUPS..] {
            let _ = fs::remove_file(self.bak_path(&stale.id));
            let _ = fs::remove_file(self.meta_path(&stale.id));
        }
        Ok(())
    }

    fn load_entry(&self, id: &str, bak_path: &Path) -> BackupEntry {
        let meta_path = self.meta_path(id);
        if let Ok(raw) = fs::read_to_string(&meta_path)
            && let Ok(parsed) = serde_json::from_str::<BackupEntry>(&raw)
        {
            return parsed;
        }

        let size_bytes = fs::metadata(bak_path).map(|m| m.len()).unwrap_or(0);
        BackupEntry {
            id: id.to_string(),
            filename: format!("{id}.bak"),
            source_path: String::new(),
            created_at: String::new(),
            size_bytes,
        }
    }

    fn bak_path(&self, id: &str) -> PathBuf {
        self.backups_dir.join(format!("{id}.bak"))
    }

    fn meta_path(&self, id: &str) -> PathBuf {
        self.backups_dir.join(format!("{id}.meta.json"))
    }
}

fn is_valid_backup_id(id: &str) -> bool {
    !id.is_empty()
        && id.starts_with("hosts-")
        && !id.contains("..")
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn validate_backup_id(id: &str) -> Result<(), String> {
    if is_valid_backup_id(id) {
        Ok(())
    } else {
        Err(format!("Invalid backup identifier '{}'.", id))
    }
}

fn format_utc_now() -> (String, String) {
    let duration = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let total_secs = duration.as_secs();
    let millis = duration.subsec_millis();

    let days = (total_secs / 86_400) as i64;
    let secs_of_day = total_secs % 86_400;
    let hour = secs_of_day / 3_600;
    let minute = (secs_of_day % 3_600) / 60;
    let second = secs_of_day % 60;

    let (year, month, day) = civil_from_days(days);
    let file_stamp =
        format!("{year:04}{month:02}{day:02}-{hour:02}{minute:02}{second:02}-{millis:03}");
    let iso_stamp =
        format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z");
    (file_stamp, iso_stamp)
}

// Howard Hinnant's civil-from-days algorithm (days since 1970-01-01).
fn civil_from_days(days_since_epoch: i64) -> (i64, u32, u32) {
    let z = days_since_epoch + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    (year, m as u32, d as u32)
}

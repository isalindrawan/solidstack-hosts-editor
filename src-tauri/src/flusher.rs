use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn system_ipconfig_path() -> PathBuf {
    #[cfg(windows)]
    {
        let system_root = std::env::var_os("SystemRoot")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
        system_root.join("System32").join("ipconfig.exe")
    }
    #[cfg(not(windows))]
    {
        PathBuf::from("ipconfig")
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DnsFlushResult {
    pub success: bool,
    pub message: String,
}

pub trait DnsFlusher: Send + Sync {
    fn flush_dns(&self) -> Result<String, String>;
}

#[derive(Debug, Default, Clone, Copy)]
pub struct WindowsDnsFlusher;

impl DnsFlusher for WindowsDnsFlusher {
    fn flush_dns(&self) -> Result<String, String> {
        let mut cmd = Command::new(system_ipconfig_path());
        cmd.arg("/flushdns");

        #[cfg(windows)]
        {
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let output = cmd
            .output()
            .map_err(|e| format!("Failed to execute ipconfig /flushdns: {}", e))?;

        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

        if output.status.success() {
            if stdout.is_empty() {
                Ok("Successfully flushed the DNS Resolver Cache.".to_string())
            } else {
                Ok(stdout)
            }
        } else {
            let detail = if !stderr.is_empty() {
                stderr
            } else if !stdout.is_empty() {
                stdout
            } else {
                format!("exited with status {}", output.status)
            };
            Err(format!("DNS flush failed: {}", detail))
        }
    }
}

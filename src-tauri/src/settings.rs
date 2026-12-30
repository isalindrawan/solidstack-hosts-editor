use crate::dns::{DEFAULT_DNS_SERVER_ID, DnsServer};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ThemePreference {
    #[default]
    System,
    Light,
    Dark,
}

fn default_auto_flush_dns() -> bool {
    true
}

fn default_dns_server_id() -> String {
    DEFAULT_DNS_SERVER_ID.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub theme: ThemePreference,
    #[serde(default = "default_auto_flush_dns")]
    pub auto_flush_dns: bool,
    #[serde(default = "default_dns_server_id")]
    pub selected_dns_server_id: String,
    #[serde(default)]
    pub custom_dns_servers: Vec<DnsServer>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: ThemePreference::default(),
            auto_flush_dns: default_auto_flush_dns(),
            selected_dns_server_id: default_dns_server_id(),
            custom_dns_servers: Vec::new(),
        }
    }
}

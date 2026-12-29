use host_editor_lib::hosts::{HostEntry, HostsNode};
use host_editor_lib::service::AppService;
use host_editor_lib::settings::{AppSettings, ThemePreference};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

static TEST_DIR_COUNTER: AtomicU64 = AtomicU64::new(0);

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(prefix: &str) -> Self {
        let id = TEST_DIR_COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "host-editor-test-{}-{}-{}",
            prefix,
            std::process::id(),
            id
        ));
        fs::create_dir_all(&path).expect("create temp test dir");
        Self { path }
    }

    fn path(&self) -> &PathBuf {
        &self.path
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn entry_tuple(node: &HostsNode) -> Option<(bool, &str, &str, Option<&str>)> {
    match node {
        HostsNode::Entry(HostEntry {
            enabled,
            ip,
            hostname,
            comment,
            ..
        }) => Some((*enabled, ip.as_str(), hostname.as_str(), comment.as_deref())),
        _ => None,
    }
}

#[test]
fn loads_system_hosts_file_and_preserves_document_structure() {
    let dir = TempDir::new("load-structure");
    let hosts_path = dir.path().join("hosts");
    let app_data = dir.path().join("appdata");
    let content = concat!(
        "# Copyright (c) 1993-2009 Microsoft Corp.\r\n",
        "\r\n",
        "127.0.0.1\tlocalhost # loopback\r\n",
        "::1 localhost\r\n",
        "# 10.0.0.5 staging.local # temporarily off\r\n",
    );
    fs::write(&hosts_path, content).unwrap();

    let service = AppService::new(hosts_path.clone(), app_data);
    let loaded = service.load_hosts(None).expect("load system hosts");

    assert!(loaded.is_system_hosts);
    assert_eq!(loaded.path, hosts_path.to_string_lossy());
    assert_eq!(loaded.raw_text, content);
    assert_eq!(loaded.document.nodes.len(), 5);

    assert!(matches!(
        &loaded.document.nodes[0],
        HostsNode::Comment { raw } if raw == "# Copyright (c) 1993-2009 Microsoft Corp."
    ));
    assert!(matches!(&loaded.document.nodes[1], HostsNode::Blank { raw } if raw.is_empty()));
    assert_eq!(
        entry_tuple(&loaded.document.nodes[2]),
        Some((true, "127.0.0.1", "localhost", Some("loopback")))
    );
    assert_eq!(
        entry_tuple(&loaded.document.nodes[3]),
        Some((true, "::1", "localhost", None))
    );
    assert_eq!(
        entry_tuple(&loaded.document.nodes[4]),
        Some((false, "10.0.0.5", "staging.local", Some("temporarily off")))
    );
}

#[test]
fn disambiguates_disabled_entries_from_prose_comments() {
    let dir = TempDir::new("disambiguate");
    let hosts_path = dir.path().join("hosts");
    let content = concat!(
        "# Copyright (c) 1993-2009 Microsoft Corp.\n",
        "#\n",
        "# 127.0.0.1\n",
        "# 127.0.0.1 not_valid!host\n",
        "# 127.0.0.1 is a local address (example)\n",
        "## 127.0.0.1 double-hash.local\n",
        "# 127.0.0.1 localhost\n",
        "#\t::1\tlocalhost # ipv6 loopback\n",
        "  #   10.0.0.1   dev.internal   #   staging  \n",
    );
    fs::write(&hosts_path, content).unwrap();

    let service = AppService::new(hosts_path, dir.path().join("appdata"));
    let loaded = service.load_hosts(None).expect("load hosts");

    assert_eq!(loaded.document.nodes.len(), 9);
    for i in 0..6 {
        assert!(
            matches!(&loaded.document.nodes[i], HostsNode::Comment { .. }),
            "expected node {i} to be Comment, got {:?}",
            loaded.document.nodes[i]
        );
    }

    assert_eq!(
        entry_tuple(&loaded.document.nodes[6]),
        Some((false, "127.0.0.1", "localhost", None))
    );
    assert_eq!(
        entry_tuple(&loaded.document.nodes[7]),
        Some((false, "::1", "localhost", Some("ipv6 loopback")))
    );
    assert_eq!(
        entry_tuple(&loaded.document.nodes[8]),
        Some((false, "10.0.0.1", "dev.internal", Some("staging")))
    );
}

#[test]
fn splits_multi_hostname_lines_for_active_and_disabled_entries() {
    let dir = TempDir::new("multi-host");
    let hosts_path = dir.path().join("hosts");
    let content = concat!(
        "127.0.0.1 site-a.local site-b.local # dev cluster\r\n",
        "# 192.168.1.50 api.local web.local # paused\r\n",
    );
    fs::write(&hosts_path, content).unwrap();

    let service = AppService::new(hosts_path, dir.path().join("appdata"));
    let loaded = service.load_hosts(None).expect("load hosts");

    assert_eq!(loaded.document.nodes.len(), 4);
    assert_eq!(
        entry_tuple(&loaded.document.nodes[0]),
        Some((true, "127.0.0.1", "site-a.local", Some("dev cluster")))
    );
    assert_eq!(
        entry_tuple(&loaded.document.nodes[1]),
        Some((true, "127.0.0.1", "site-b.local", Some("dev cluster")))
    );
    assert_eq!(
        entry_tuple(&loaded.document.nodes[2]),
        Some((false, "192.168.1.50", "api.local", Some("paused")))
    );
    assert_eq!(
        entry_tuple(&loaded.document.nodes[3]),
        Some((false, "192.168.1.50", "web.local", Some("paused")))
    );

    let ids: Vec<&str> = loaded
        .document
        .nodes
        .iter()
        .filter_map(|n| match n {
            HostsNode::Entry(e) => Some(e.id.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(ids.len(), 4);
    assert_ne!(ids[0], ids[1]);
    assert_ne!(ids[2], ids[3]);
}

#[test]
fn handles_empty_file_explicit_path_and_missing_file_error() {
    let dir = TempDir::new("edge-paths");
    let sys_hosts = dir.path().join("system_hosts");
    let other_hosts = dir.path().join("custom_hosts");
    fs::write(&sys_hosts, "").unwrap();
    fs::write(&other_hosts, "127.0.0.1 custom.local\n").unwrap();

    let service = AppService::new(sys_hosts, dir.path().join("appdata"));

    let empty = service.load_hosts(None).expect("load empty system hosts");
    assert!(empty.is_system_hosts);
    assert!(empty.document.nodes.is_empty());

    let custom = service
        .load_hosts(Some(other_hosts))
        .expect("load explicit hosts");
    assert!(!custom.is_system_hosts);
    assert_eq!(
        entry_tuple(&custom.document.nodes[0]),
        Some((true, "127.0.0.1", "custom.local", None))
    );

    let missing = service.load_hosts(Some(dir.path().join("does-not-exist")));
    assert!(missing.is_err());
}

#[test]
fn persists_and_loads_theme_settings_in_app_data_dir() {
    let dir = TempDir::new("settings");
    let hosts_path = dir.path().join("hosts");
    let app_data = dir.path().join("appdata");
    let service = AppService::new(hosts_path, app_data.clone());

    let initial = service.load_settings().expect("default settings");
    assert_eq!(initial.theme, ThemePreference::System);

    let saved_dark = service
        .save_settings(&AppSettings {
            theme: ThemePreference::Dark,
        })
        .expect("save dark theme");
    assert_eq!(saved_dark.theme, ThemePreference::Dark);
    assert!(app_data.join("settings.json").exists());

    let reloaded = service.load_settings().expect("reload dark theme");
    assert_eq!(reloaded.theme, ThemePreference::Dark);

    service
        .save_settings(&AppSettings {
            theme: ThemePreference::Light,
        })
        .expect("save light theme");
    assert_eq!(
        service.load_settings().expect("reload light theme").theme,
        ThemePreference::Light
    );
}

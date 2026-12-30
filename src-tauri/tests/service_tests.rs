use solidstack_hosts_editor_lib::dns::{
    DEFAULT_DNS_SERVER_ID, DnsARecord, DnsProtocol, DnsResolver, DnsServer, builtin_dns_servers,
    decode_a_response, encode_a_query, extract_hostname_from_input, validate_custom_dns_server,
};
use solidstack_hosts_editor_lib::flusher::DnsFlusher;
use solidstack_hosts_editor_lib::hosts::{
    HostEntry, HostsNode, UpsertAction, ValidationField, parse_raw_hosts, serialize_hosts,
    upsert_entry,
};
use solidstack_hosts_editor_lib::service::{AppService, SaveError};
use solidstack_hosts_editor_lib::settings::{AppSettings, ThemePreference};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

struct FakeFlusher {
    calls: AtomicUsize,
    next_result: Mutex<Result<String, String>>,
}

impl FakeFlusher {
    fn ok(message: &str) -> Arc<Self> {
        Arc::new(Self {
            calls: AtomicUsize::new(0),
            next_result: Mutex::new(Ok(message.to_string())),
        })
    }

    fn call_count(&self) -> usize {
        self.calls.load(Ordering::SeqCst)
    }

    fn set_result(&self, res: Result<String, String>) {
        *self.next_result.lock().unwrap() = res;
    }
}

impl DnsFlusher for FakeFlusher {
    fn flush_dns(&self) -> Result<String, String> {
        self.calls.fetch_add(1, Ordering::SeqCst);
        self.next_result.lock().unwrap().clone()
    }
}

static TEST_DIR_COUNTER: AtomicU64 = AtomicU64::new(0);

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(prefix: &str) -> Self {
        let id = TEST_DIR_COUNTER.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!(
            "solidstack-hosts-editor-test-{}-{}-{}",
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
    for (i, node) in loaded.document.nodes.iter().enumerate().take(6) {
        assert!(
            matches!(node, HostsNode::Comment { .. }),
            "expected node {i} to be Comment, got {:?}",
            node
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
            ..AppSettings::default()
        })
        .expect("save dark theme");
    assert_eq!(saved_dark.theme, ThemePreference::Dark);
    assert!(app_data.join("settings.json").exists());

    let reloaded = service.load_settings().expect("reload dark theme");
    assert_eq!(reloaded.theme, ThemePreference::Dark);

    service
        .save_settings(&AppSettings {
            theme: ThemePreference::Light,
            ..AppSettings::default()
        })
        .expect("save light theme");
    assert_eq!(
        service.load_settings().expect("reload light theme").theme,
        ThemePreference::Light
    );
}

#[test]
fn upsert_appends_new_active_entry_when_hostname_does_not_exist() {
    let dir = TempDir::new("upsert-new");
    let hosts_path = dir.path().join("hosts");
    fs::write(
        &hosts_path,
        "# Header\r\n\r\n127.0.0.1 localhost # loopback\r\n",
    )
    .unwrap();

    let service = AppService::new(hosts_path, dir.path().join("appdata"));
    let loaded = service.load_hosts(None).expect("load hosts");

    let result = upsert_entry(
        loaded.document,
        "10.0.0.9",
        "New-Service.Local",
        Some("new service"),
    )
    .expect("upsert new entry");

    assert_eq!(result.action, UpsertAction::Added);
    assert_eq!(result.removed_duplicates, 0);
    assert_eq!(result.document.nodes.len(), 4);
    assert!(matches!(
        &result.document.nodes[0],
        HostsNode::Comment { .. }
    ));
    assert!(matches!(&result.document.nodes[1], HostsNode::Blank { .. }));
    assert_eq!(
        entry_tuple(&result.document.nodes[2]),
        Some((true, "127.0.0.1", "localhost", Some("loopback")))
    );
    assert_eq!(
        entry_tuple(&result.document.nodes[3]),
        Some((true, "10.0.0.9", "new-service.local", Some("new service")))
    );

    let ids: Vec<&str> = result
        .document
        .nodes
        .iter()
        .filter_map(|n| match n {
            HostsNode::Entry(e) => Some(e.id.as_str()),
            _ => None,
        })
        .collect();
    assert_eq!(ids.len(), 2);
    assert_ne!(ids[0], ids[1]);
}

#[test]
fn upsert_updates_existing_active_entry_in_place_case_insensitively() {
    let dir = TempDir::new("upsert-active");
    let hosts_path = dir.path().join("hosts");
    fs::write(
        &hosts_path,
        "127.0.0.1 api.example.com # original\r\n127.0.0.1 other.local\r\n",
    )
    .unwrap();

    let service = AppService::new(hosts_path, dir.path().join("appdata"));
    let loaded = service.load_hosts(None).expect("load hosts");

    // Updating without comment preserves existing comment
    let first = upsert_entry(loaded.document, "10.0.0.2", "API.EXAMPLE.COM", None)
        .expect("upsert active entry without comment");

    assert_eq!(first.action, UpsertAction::Updated);
    assert_eq!(first.removed_duplicates, 0);
    assert_eq!(first.document.nodes.len(), 2);
    assert_eq!(
        entry_tuple(&first.document.nodes[0]),
        Some((true, "10.0.0.2", "api.example.com", Some("original")))
    );
    assert_eq!(
        entry_tuple(&first.document.nodes[1]),
        Some((true, "127.0.0.1", "other.local", None))
    );

    // Updating with comment replaces comment and trims trailing dot
    let second = upsert_entry(
        first.document,
        "10.0.0.3",
        "api.example.com.",
        Some("updated"),
    )
    .expect("upsert active entry with comment");

    assert_eq!(second.action, UpsertAction::Updated);
    assert_eq!(second.removed_duplicates, 0);
    assert_eq!(
        entry_tuple(&second.document.nodes[0]),
        Some((true, "10.0.0.3", "api.example.com", Some("updated")))
    );
}

#[test]
fn upsert_updates_and_auto_enables_existing_disabled_entry() {
    let dir = TempDir::new("upsert-disabled");
    let hosts_path = dir.path().join("hosts");
    fs::write(&hosts_path, "# 10.0.0.5 staging.local # old note\r\n").unwrap();

    let service = AppService::new(hosts_path, dir.path().join("appdata"));
    let loaded = service.load_hosts(None).expect("load hosts");

    let result = upsert_entry(loaded.document, "10.0.0.8", "STAGING.local", None)
        .expect("upsert disabled entry");

    assert_eq!(result.action, UpsertAction::Reenabled);
    assert_eq!(result.removed_duplicates, 0);
    assert_eq!(result.document.nodes.len(), 1);
    assert_eq!(
        entry_tuple(&result.document.nodes[0]),
        Some((true, "10.0.0.8", "staging.local", Some("old note")))
    );
}

#[test]
fn upsert_consolidates_multiple_matches_preferring_last_active() {
    let dir = TempDir::new("upsert-multi-active");
    let hosts_path = dir.path().join("hosts");
    let content = concat!(
        "# 1.1.1.1 dup.local # first disabled\r\n",
        "2.2.2.2 dup.local # first active\r\n",
        "127.0.0.1 keep.local\r\n",
        "3.3.3.3 DUP.LOCAL # last active\r\n",
        "# 4.4.4.4 dup.local # trailing disabled\r\n",
    );
    fs::write(&hosts_path, content).unwrap();

    let service = AppService::new(hosts_path, dir.path().join("appdata"));
    let loaded = service.load_hosts(None).expect("load hosts");

    let result = upsert_entry(loaded.document, "9.9.9.9", "dup.local", Some("fresh"))
        .expect("upsert multi-match active");

    assert_eq!(result.action, UpsertAction::Updated);
    assert_eq!(result.removed_duplicates, 3);
    assert_eq!(result.document.nodes.len(), 2);
    assert_eq!(
        entry_tuple(&result.document.nodes[0]),
        Some((true, "127.0.0.1", "keep.local", None))
    );
    assert_eq!(
        entry_tuple(&result.document.nodes[1]),
        Some((true, "9.9.9.9", "DUP.LOCAL", Some("fresh")))
    );
}

#[test]
fn upsert_consolidates_multiple_disabled_matches_preferring_last_disabled() {
    let dir = TempDir::new("upsert-multi-disabled");
    let hosts_path = dir.path().join("hosts");
    let content = concat!(
        "# 1.1.1.1 old.local # first\r\n",
        "127.0.0.1 keep.local\r\n",
        "# 2.2.2.2 OLD.LOCAL # second\r\n",
    );
    fs::write(&hosts_path, content).unwrap();

    let service = AppService::new(hosts_path, dir.path().join("appdata"));
    let loaded = service.load_hosts(None).expect("load hosts");

    let result = upsert_entry(loaded.document, "8.8.8.8", "old.local", None)
        .expect("upsert multi-match disabled");

    assert_eq!(result.action, UpsertAction::Reenabled);
    assert_eq!(result.removed_duplicates, 1);
    assert_eq!(result.document.nodes.len(), 2);
    assert_eq!(
        entry_tuple(&result.document.nodes[0]),
        Some((true, "127.0.0.1", "keep.local", None))
    );
    assert_eq!(
        entry_tuple(&result.document.nodes[1]),
        Some((true, "8.8.8.8", "OLD.LOCAL", Some("second")))
    );
}

#[test]
fn upsert_rejects_blank_ip_or_hostname() {
    let dir = TempDir::new("upsert-blank");
    let hosts_path = dir.path().join("hosts");
    fs::write(&hosts_path, "").unwrap();

    let service = AppService::new(hosts_path, dir.path().join("appdata"));
    let loaded = service.load_hosts(None).expect("load hosts");

    assert!(upsert_entry(loaded.document.clone(), "   ", "example.com", None).is_err());

    assert!(upsert_entry(loaded.document, "127.0.0.1", "  .  ", None).is_err());
}

#[test]
fn save_hosts_preserves_comments_blank_lines_inline_comments_order_and_crlf() {
    let dir = TempDir::new("save-roundtrip");
    let hosts_path = dir.path().join("hosts");
    let initial = concat!(
        "# Copyright (c) 1993-2009 Microsoft Corp.\n",
        "\n",
        "127.0.0.1   localhost # loopback\n",
        "::1 localhost\n",
        "# 10.0.0.5   staging.local # temporarily off\n",
        "# 10.0.0.6   quiet.local\n",
        "# Trailing prose comment\n",
    );
    fs::write(&hosts_path, initial).unwrap();

    let service = AppService::with_flusher(
        hosts_path.clone(),
        dir.path().join("appdata"),
        FakeFlusher::ok("ok"),
    );
    let loaded = service.load_hosts(None).expect("load hosts");

    let saved = service
        .save_hosts(hosts_path.clone(), &loaded.document, Some(false))
        .expect("save hosts");

    assert!(saved.is_system_hosts);
    assert_eq!(saved.path, hosts_path.to_string_lossy());

    let expected = concat!(
        "# Copyright (c) 1993-2009 Microsoft Corp.\r\n",
        "\r\n",
        "127.0.0.1\tlocalhost # loopback\r\n",
        "::1\tlocalhost\r\n",
        "# 10.0.0.5\tstaging.local # temporarily off\r\n",
        "# 10.0.0.6\tquiet.local\r\n",
        "# Trailing prose comment\r\n",
    );
    assert_eq!(saved.raw_text, expected);

    let on_disk = fs::read_to_string(&hosts_path).expect("read saved hosts");
    assert_eq!(on_disk, expected);
}

#[test]
fn save_hosts_blocks_invalid_ip_and_hostname_for_active_and_disabled_entries() {
    let dir = TempDir::new("save-validation");
    let hosts_path = dir.path().join("hosts");
    let original = concat!(
        "127.0.0.1\tlocalhost\r\n",
        "# 10.0.0.5\tstaging.local\r\n",
        "192.168.1.10\tapi.local\r\n",
    );
    fs::write(&hosts_path, original).unwrap();

    let service = AppService::new(hosts_path.clone(), dir.path().join("appdata"));
    let mut loaded = service.load_hosts(None).expect("load hosts");

    // Corrupt active entry IP, disabled entry hostname, and third entry's IP + hostname
    if let HostsNode::Entry(ref mut e) = loaded.document.nodes[0] {
        e.ip = "999.999.1.1".to_string();
    }
    if let HostsNode::Entry(ref mut e) = loaded.document.nodes[1] {
        e.hostname = "bad_host!.local".to_string();
    }
    if let HostsNode::Entry(ref mut e) = loaded.document.nodes[2] {
        e.ip = "".to_string();
        e.hostname = "-leading-dash.local".to_string();
    }

    let err = service
        .save_hosts(hosts_path.clone(), &loaded.document, Some(false))
        .expect_err("expected validation failure");

    match err {
        SaveError::Validation { errors } => {
            assert_eq!(errors.len(), 4);
            assert!(
                errors
                    .iter()
                    .any(|e| e.entry_id == "entry-1" && e.field == ValidationField::Ip)
            );
            assert!(
                errors
                    .iter()
                    .any(|e| e.entry_id == "entry-2" && e.field == ValidationField::Hostname)
            );
            assert!(
                errors
                    .iter()
                    .any(|e| e.entry_id == "entry-3" && e.field == ValidationField::Ip)
            );
            assert!(
                errors
                    .iter()
                    .any(|e| e.entry_id == "entry-3" && e.field == ValidationField::Hostname)
            );
        }
        other => panic!("expected SaveError::Validation, got {:?}", other),
    }

    // File on disk must remain untouched
    let on_disk = fs::read_to_string(&hosts_path).expect("read original hosts");
    assert_eq!(on_disk, original);
}

#[test]
fn save_hosts_supports_save_as_to_new_path_and_reopening_it() {
    let dir = TempDir::new("save-as-open");
    let sys_hosts = dir.path().join("system_hosts");
    let export_hosts = dir.path().join("exported_hosts");
    fs::write(&sys_hosts, "127.0.0.1\tlocalhost # main\r\n").unwrap();

    let service = AppService::new(sys_hosts.clone(), dir.path().join("appdata"));
    let loaded = service.load_hosts(None).expect("load system hosts");
    let upserted = upsert_entry(
        loaded.document,
        "10.10.0.5",
        "custom.env.local",
        Some("exported"),
    )
    .expect("upsert");

    let saved = service
        .save_hosts(export_hosts.clone(), &upserted.document, Some(false))
        .expect("save as new file");

    assert!(!saved.is_system_hosts);
    assert_eq!(saved.path, export_hosts.to_string_lossy());
    assert!(export_hosts.exists());

    // Original system hosts file untouched
    assert_eq!(
        fs::read_to_string(&sys_hosts).unwrap(),
        "127.0.0.1\tlocalhost # main\r\n"
    );

    // Reopen the exported file
    let reopened = service
        .load_hosts(Some(export_hosts.clone()))
        .expect("open exported hosts");
    assert!(!reopened.is_system_hosts);
    assert_eq!(reopened.path, export_hosts.to_string_lossy());
    assert_eq!(reopened.document.nodes.len(), 2);
    assert_eq!(
        entry_tuple(&reopened.document.nodes[1]),
        Some((true, "10.10.0.5", "custom.env.local", Some("exported")))
    );
}

#[test]
fn serialize_and_parse_raw_hosts_round_trip_preserves_structure() {
    let dir = TempDir::new("raw-roundtrip");
    let hosts_path = dir.path().join("hosts");
    let initial = concat!(
        "# Header comment\r\n",
        "\r\n",
        "127.0.0.1\tlocalhost # loopback\r\n",
        "# 10.0.0.5\tstaging.local # paused\r\n",
        "::1\tlocalhost\r\n",
    );
    fs::write(&hosts_path, initial).unwrap();

    let service = AppService::new(hosts_path, dir.path().join("appdata"));
    let loaded = service.load_hosts(None).expect("load hosts");

    let serialized = serialize_hosts(&loaded.document);
    assert_eq!(serialized, initial);

    let edited_raw = concat!(
        "# Header comment\r\n",
        "\r\n",
        "127.0.0.1\tlocalhost # loopback\r\n",
        "10.0.0.5\tstaging.local # now active\r\n",
        "192.168.1.20\tapp.local web.local # split\r\n",
    );
    let parsed = parse_raw_hosts(edited_raw);

    assert!(
        parsed.errors.is_empty(),
        "expected no errors, got {:?}",
        parsed.errors
    );
    assert_eq!(parsed.document.nodes.len(), 6);
    assert!(matches!(
        &parsed.document.nodes[0],
        HostsNode::Comment { raw } if raw == "# Header comment"
    ));
    assert!(matches!(&parsed.document.nodes[1], HostsNode::Blank { raw } if raw.is_empty()));
    assert_eq!(
        entry_tuple(&parsed.document.nodes[2]),
        Some((true, "127.0.0.1", "localhost", Some("loopback")))
    );
    assert_eq!(
        entry_tuple(&parsed.document.nodes[3]),
        Some((true, "10.0.0.5", "staging.local", Some("now active")))
    );
    assert_eq!(
        entry_tuple(&parsed.document.nodes[4]),
        Some((true, "192.168.1.20", "app.local", Some("split")))
    );
    assert_eq!(
        entry_tuple(&parsed.document.nodes[5]),
        Some((true, "192.168.1.20", "web.local", Some("split")))
    );
}

#[test]
fn parse_raw_hosts_reports_line_level_errors_for_malformed_active_lines_only() {
    let raw = concat!(
        "# Prose comment with 999.999.999.999 is not an error\r\n",
        "\r\n",
        "127.0.0.1\tlocalhost\r\n",
        "999.0.0.1\tbad-ip.local\r\n",
        "10.0.0.1\r\n",
        "10.0.0.2\tbad_host!.local\r\n",
        "# 10.0.0.3\tdisabled-valid.local\r\n",
    );

    let parsed = parse_raw_hosts(raw);

    assert_eq!(parsed.errors.len(), 3);
    assert_eq!(parsed.errors[0].line, 4);
    assert!(parsed.errors[0].message.contains("999.0.0.1"));
    assert_eq!(parsed.errors[1].line, 5);
    assert!(parsed.errors[1].message.to_lowercase().contains("hostname"));
    assert_eq!(parsed.errors[2].line, 6);
    assert!(parsed.errors[2].message.contains("bad_host!.local"));
}

#[test]
fn save_hosts_creates_timestamped_backup_with_metadata_in_app_data_dir() {
    let dir = TempDir::new("backup-create");
    let hosts_dir = dir.path().join("etc");
    fs::create_dir_all(&hosts_dir).unwrap();
    let hosts_path = hosts_dir.join("hosts");
    let app_data = dir.path().join("appdata");
    let original = "127.0.0.1\tlocalhost # v1\r\n";
    fs::write(&hosts_path, original).unwrap();

    let service = AppService::with_flusher(
        hosts_path.clone(),
        app_data.clone(),
        FakeFlusher::ok("flushed"),
    );

    // Save As to a brand-new file does not create a backup
    let new_path = dir.path().join("brand_new_hosts");
    let loaded = service.load_hosts(None).expect("load hosts");
    let save_new = service
        .save_hosts(new_path.clone(), &loaded.document, None)
        .expect("save new file");
    assert!(save_new.backup.is_none());
    assert!(service.list_backups().expect("list backups").is_empty());

    // Overwriting existing hosts file creates a backup in AppData/backups
    let updated = upsert_entry(loaded.document, "10.0.0.2", "app.local", None).expect("upsert");
    let saved = service
        .save_hosts(hosts_path.clone(), &updated.document, None)
        .expect("save overwrite");

    let backup = saved.backup.expect("expected backup entry");
    assert!(backup.filename.starts_with("hosts-"));
    assert!(backup.filename.ends_with(".bak"));
    assert_eq!(backup.source_path, hosts_path.to_string_lossy());
    assert_eq!(backup.size_bytes, original.len() as u64);
    assert!(!backup.created_at.is_empty());

    // System hosts directory remains uncluttered (only the hosts file itself)
    let etc_entries: Vec<_> = fs::read_dir(&hosts_dir)
        .unwrap()
        .map(|e| e.unwrap().file_name())
        .collect();
    assert_eq!(etc_entries.len(), 1);

    let backups = service.list_backups().expect("list backups");
    assert_eq!(backups.len(), 1);
    assert_eq!(backups[0], backup);

    let content = service.read_backup(&backup.id).expect("read backup");
    assert_eq!(content.backup, backup);
    assert_eq!(content.raw_text, original);
}

#[test]
fn backup_rotation_retains_at_most_20_newest_backups() {
    let dir = TempDir::new("backup-rotation");
    let hosts_path = dir.path().join("hosts");
    let app_data = dir.path().join("appdata");
    fs::write(&hosts_path, "127.0.0.1\tv0.local\r\n").unwrap();

    let service = AppService::with_flusher(
        hosts_path.clone(),
        app_data.clone(),
        FakeFlusher::ok("flushed"),
    );

    // 25 overwrites -> backs up v0..v24
    for i in 1..=25 {
        let doc = solidstack_hosts_editor_lib::hosts::parse_hosts(&format!("127.0.0.1\tv{i}.local\r\n"));
        service
            .save_hosts(hosts_path.clone(), &doc, Some(false))
            .expect("save iteration");
    }

    let backups = service.list_backups().expect("list backups");
    assert_eq!(backups.len(), 20);

    // Newest backup should be v24 (just before the 25th save), oldest retained should be v5
    let newest = service.read_backup(&backups[0].id).expect("read newest");
    assert!(
        newest.raw_text.contains("v24.local"),
        "expected newest backup to contain v24.local, got {}",
        newest.raw_text
    );

    let oldest = service.read_backup(&backups[19].id).expect("read oldest");
    assert!(
        oldest.raw_text.contains("v5.local"),
        "expected oldest retained backup to contain v5.local, got {}",
        oldest.raw_text
    );

    // Confirm on-disk pruning removed both .bak and .meta.json files beyond 20
    let backups_dir = app_data.join("backups");
    let bak_count = fs::read_dir(&backups_dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().and_then(|s| s.to_str()) == Some("bak"))
        .count();
    let meta_count = fs::read_dir(&backups_dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| e.file_name().to_string_lossy().ends_with(".meta.json"))
        .count();
    assert_eq!(bak_count, 20);
    assert_eq!(meta_count, 20);
}

#[test]
fn restore_backup_restores_contents_and_rejects_invalid_backup_id() {
    let dir = TempDir::new("backup-restore");
    let hosts_path = dir.path().join("hosts");
    let app_data = dir.path().join("appdata");
    let v1 = "127.0.0.1\tv1.local # original\r\n";
    fs::write(&hosts_path, v1).unwrap();

    let flusher = FakeFlusher::ok("Flushed DNS");
    let service = AppService::with_flusher(hosts_path.clone(), app_data, flusher.clone());

    // Overwrite with v2 -> creates backup of v1
    let doc_v2 = solidstack_hosts_editor_lib::hosts::parse_hosts("10.0.0.2\tv2.local\r\n");
    let saved = service
        .save_hosts(hosts_path.clone(), &doc_v2, Some(false))
        .expect("save v2");
    let backup_v1 = saved.backup.expect("backup of v1");
    assert_eq!(flusher.call_count(), 0);

    // Restore v1
    let restored = service.restore_backup(&backup_v1.id).expect("restore v1");
    assert_eq!(restored.path, hosts_path.to_string_lossy());
    assert!(restored.is_system_hosts);
    assert_eq!(restored.raw_text, v1);
    assert_eq!(
        entry_tuple(&restored.document.nodes[0]),
        Some((true, "127.0.0.1", "v1.local", Some("original")))
    );
    assert_eq!(fs::read_to_string(&hosts_path).unwrap(), v1);
    assert_eq!(flusher.call_count(), 1);
    assert!(restored.flush_result.as_ref().is_some_and(|r| r.success));

    // A safety backup of v2 was created before restoring v1
    let backups = service.list_backups().expect("list backups after restore");
    assert_eq!(backups.len(), 2);
    let newest = service
        .read_backup(&backups[0].id)
        .expect("read safety backup");
    assert!(newest.raw_text.contains("v2.local"));

    // Rejects path traversal and missing IDs
    assert!(service.read_backup("../settings.json").is_err());
    assert!(service.restore_backup("..\\settings.json").is_err());
    assert!(service.restore_backup("does-not-exist").is_err());
}

#[test]
fn auto_flush_dns_respects_setting_system_path_and_surfaces_errors() {
    let dir = TempDir::new("dns-flush");
    let sys_hosts = dir.path().join("system_hosts");
    let custom_hosts = dir.path().join("custom_hosts");
    let app_data = dir.path().join("appdata");
    fs::write(&sys_hosts, "127.0.0.1\tlocalhost\r\n").unwrap();
    fs::write(&custom_hosts, "127.0.0.1\tcustom.local\r\n").unwrap();

    // Backward-compatible settings JSON without autoFlushDns defaults to true
    fs::create_dir_all(&app_data).unwrap();
    fs::write(app_data.join("settings.json"), r#"{"theme":"dark"}"#).unwrap();

    let flusher = FakeFlusher::ok("Successfully flushed the DNS Resolver Cache.");
    let service = AppService::with_flusher(sys_hosts.clone(), app_data, flusher.clone());

    let settings = service.load_settings().expect("load legacy settings");
    assert_eq!(settings.theme, ThemePreference::Dark);
    assert!(settings.auto_flush_dns);

    let doc = service
        .load_hosts(None)
        .expect("load system hosts")
        .document;

    // Saving system hosts with auto_flush_dns=true invokes flusher
    let saved_sys = service
        .save_hosts(sys_hosts.clone(), &doc, None)
        .expect("save system hosts");
    assert_eq!(flusher.call_count(), 1);
    let flush_res = saved_sys.flush_result.expect("expected flush result");
    assert!(flush_res.success);
    assert!(flush_res.message.contains("Successfully flushed"));

    // Saving non-system hosts does NOT invoke flusher even when auto_flush_dns=true
    let saved_custom = service
        .save_hosts(custom_hosts.clone(), &doc, Some(true))
        .expect("save custom hosts");
    assert_eq!(flusher.call_count(), 1);
    assert!(saved_custom.flush_result.is_none());

    // Disabling auto_flush_dns in settings prevents auto-flush on system hosts save
    service
        .save_settings(&AppSettings {
            theme: ThemePreference::Dark,
            auto_flush_dns: false,
            ..AppSettings::default()
        })
        .expect("disable auto flush");
    assert!(!service.load_settings().unwrap().auto_flush_dns);

    let saved_no_flush = service
        .save_hosts(sys_hosts.clone(), &doc, None)
        .expect("save without flush");
    assert_eq!(flusher.call_count(), 1);
    assert!(saved_no_flush.flush_result.is_none());

    // Manual flush_dns still works when auto_flush_dns is disabled
    let manual = service.flush_dns();
    assert_eq!(flusher.call_count(), 2);
    assert!(manual.success);

    // Flusher error during Save does not fail the Save, and surfaces error in flush_result
    flusher.set_result(Err("ipconfig failed: access denied".to_string()));
    let saved_err_flush = service
        .save_hosts(sys_hosts.clone(), &doc, Some(true))
        .expect("save succeeds even if flush fails");
    assert_eq!(flusher.call_count(), 3);
    let err_res = saved_err_flush.flush_result.expect("flush error result");
    assert!(!err_res.success);
    assert!(err_res.message.contains("access denied"));

    // Manual flush_dns also surfaces error cleanly
    let manual_err = service.flush_dns();
    assert_eq!(flusher.call_count(), 4);
    assert!(!manual_err.success);
    assert!(manual_err.message.contains("access denied"));
}

#[derive(Default)]
struct FakeDnsResolver {
    responses: HashMap<String, Result<Vec<DnsARecord>, String>>,
    calls: Mutex<Vec<(String, DnsServer)>>,
}

impl FakeDnsResolver {
    fn with_responses(responses: HashMap<String, Result<Vec<DnsARecord>, String>>) -> Self {
        Self {
            responses,
            calls: Mutex::new(Vec::new()),
        }
    }

    fn recorded_calls(&self) -> Vec<(String, DnsServer)> {
        self.calls.lock().unwrap().clone()
    }
}

impl DnsResolver for FakeDnsResolver {
    fn resolve_a(&self, hostname: &str, server: &DnsServer) -> Result<Vec<DnsARecord>, String> {
        self.calls
            .lock()
            .unwrap()
            .push((hostname.to_string(), server.clone()));
        self.responses
            .get(hostname)
            .cloned()
            .unwrap_or_else(|| Err("Domain not found (NXDOMAIN).".to_string()))
    }
}

#[test]
fn extracts_and_normalizes_hostnames_from_urls_and_rejects_malformed_inputs() {
    assert_eq!(
        extract_hostname_from_input("https://Sub.Example.com/path?query=1#section").unwrap(),
        "sub.example.com"
    );
    assert_eq!(
        extract_hostname_from_input("http://API.Example.COM:8080/v1/items").unwrap(),
        "api.example.com"
    );
    assert_eq!(
        extract_hostname_from_input("example.com/foo/bar?x=1").unwrap(),
        "example.com"
    );
    assert_eq!(
        extract_hostname_from_input("  Example.COM.  ").unwrap(),
        "example.com"
    );
    assert_eq!(
        extract_hostname_from_input("sub.example.com:443").unwrap(),
        "sub.example.com"
    );

    for invalid in [
        "",
        "   ",
        "http://",
        "https:///only-path",
        "ftp://example.com",
        "not a valid host",
        "example..com",
        "bad_host!.com",
        "127.0.0.1",
        "example.com:99999",
        "example.com:abc",
    ] {
        assert!(
            extract_hostname_from_input(invalid).is_err(),
            "expected '{}' to be rejected",
            invalid
        );
    }
}

#[test]
fn encodes_and_decodes_dns_wire_a_queries_and_handles_compression_truncation_and_rcodes() {
    let query = encode_a_query("example.com", 0x1234).expect("encode query");
    assert!(query.len() > 12);
    assert_eq!(&query[0..2], &[0x12, 0x34]); // tx id
    assert_eq!(&query[2..4], &[0x01, 0x00]); // RD=1
    assert_eq!(&query[4..6], &[0x00, 0x01]); // QDCOUNT=1

    // Build a wire response mirroring the question + 1 CNAME + 2 A answers using compression pointer 0xC0 0x0C
    let mut resp = query.clone();
    resp[2] = 0x81; // QR=1, RD=1
    resp[3] = 0x80; // RA=1, RCODE=0
    resp[6] = 0x00;
    resp[7] = 0x03; // ANCOUNT=3

    // Answer 1: CNAME (should be skipped)
    resp.extend_from_slice(&[0xC0, 0x0C]); // pointer to question name
    resp.extend_from_slice(&[0x00, 0x05]); // TYPE=CNAME
    resp.extend_from_slice(&[0x00, 0x01]); // CLASS=IN
    resp.extend_from_slice(&60u32.to_be_bytes());
    resp.extend_from_slice(&2u16.to_be_bytes());
    resp.extend_from_slice(&[0xC0, 0x0C]);

    // Answer 2: A 93.184.216.34 TTL 300
    resp.extend_from_slice(&[0xC0, 0x0C]);
    resp.extend_from_slice(&[0x00, 0x01]); // TYPE=A
    resp.extend_from_slice(&[0x00, 0x01]); // CLASS=IN
    resp.extend_from_slice(&300u32.to_be_bytes());
    resp.extend_from_slice(&4u16.to_be_bytes());
    resp.extend_from_slice(&[93, 184, 216, 34]);

    // Answer 3: A 93.184.216.35 TTL 120
    resp.extend_from_slice(&[0xC0, 0x0C]);
    resp.extend_from_slice(&[0x00, 0x01]);
    resp.extend_from_slice(&[0x00, 0x01]);
    resp.extend_from_slice(&120u32.to_be_bytes());
    resp.extend_from_slice(&4u16.to_be_bytes());
    resp.extend_from_slice(&[93, 184, 216, 35]);

    let (records, truncated) = decode_a_response(&resp, Some(0x1234)).expect("decode response");
    assert!(!truncated);
    assert_eq!(
        records,
        vec![
            DnsARecord {
                ip: "93.184.216.34".to_string(),
                ttl: 300,
            },
            DnsARecord {
                ip: "93.184.216.35".to_string(),
                ttl: 120,
            },
        ]
    );

    // TC bit set -> truncated = true
    let mut tc_resp = query.clone();
    tc_resp[2] = 0x83; // QR=1, TC=1, RD=1
    tc_resp[3] = 0x80;
    let (_, is_truncated) = decode_a_response(&tc_resp, Some(0x1234)).expect("decode truncated");
    assert!(is_truncated);

    // NXDOMAIN (RCODE=3) -> error
    let mut nx_resp = query.clone();
    nx_resp[2] = 0x81;
    nx_resp[3] = 0x83;
    let err = decode_a_response(&nx_resp, Some(0x1234)).expect_err("nxdomain error");
    assert!(err.to_lowercase().contains("nxdomain"));
}

#[test]
fn provides_builtin_doh_and_udp_presets_and_persists_selected_dns_server() {
    let presets = builtin_dns_servers();
    assert_eq!(presets.len(), 8);
    assert!(presets.iter().all(|s| s.builtin));

    for expected_id in [
        "cloudflare-doh",
        "google-doh",
        "quad9-doh",
        "adguard-doh",
        "cloudflare-udp",
        "google-udp",
        "quad9-udp",
        "adguard-udp",
    ] {
        assert!(
            presets.iter().any(|s| s.id == expected_id),
            "missing preset {}",
            expected_id
        );
    }

    assert_eq!(DEFAULT_DNS_SERVER_ID, "cloudflare-doh");

    let dir = TempDir::new("dns-settings");
    let app_data = dir.path().join("appdata");
    fs::create_dir_all(&app_data).unwrap();

    // Backward-compatible deserialization when settings.json lacks selectedDnsServerId
    fs::write(app_data.join("settings.json"), r#"{"theme":"dark"}"#).unwrap();
    let service = AppService::new(dir.path().join("hosts"), app_data.clone());
    let loaded = service.load_settings().expect("load legacy settings");
    assert_eq!(loaded.theme, ThemePreference::Dark);
    assert_eq!(loaded.selected_dns_server_id, DEFAULT_DNS_SERVER_ID);

    // Persist updated selected_dns_server_id
    let saved = service
        .save_settings(&AppSettings {
            theme: ThemePreference::Light,
            selected_dns_server_id: "quad9-udp".to_string(),
            ..AppSettings::default()
        })
        .expect("save dns server selection");
    assert_eq!(saved.selected_dns_server_id, "quad9-udp");

    let reloaded = service.load_settings().expect("reload settings");
    assert_eq!(reloaded.theme, ThemePreference::Light);
    assert_eq!(reloaded.selected_dns_server_id, "quad9-udp");
}

#[test]
fn lookup_dns_single_dispatches_doh_and_udp_handles_single_multi_and_errors() {
    let dir = TempDir::new("dns-lookup");
    let mut responses = HashMap::new();
    responses.insert(
        "single.example.com".to_string(),
        Ok(vec![DnsARecord {
            ip: "93.184.216.34".to_string(),
            ttl: 300,
        }]),
    );
    responses.insert(
        "multi.example.com".to_string(),
        Ok(vec![
            DnsARecord {
                ip: "1.2.3.4".to_string(),
                ttl: 60,
            },
            DnsARecord {
                ip: "1.2.3.5".to_string(),
                ttl: 120,
            },
        ]),
    );
    responses.insert("empty.example.com".to_string(), Ok(vec![]));
    responses.insert(
        "timeout.example.com".to_string(),
        Err("DNS lookup timed out.".to_string()),
    );

    let fake = Arc::new(FakeDnsResolver::with_responses(responses));
    let service = AppService::with_dns_resolver(
        dir.path().join("hosts"),
        dir.path().join("appdata"),
        fake.clone(),
    );

    let presets = builtin_dns_servers();
    let doh_server = presets
        .iter()
        .find(|s| s.id == "cloudflare-doh")
        .unwrap()
        .clone();
    let udp_server = presets
        .iter()
        .find(|s| s.id == "google-udp")
        .unwrap()
        .clone();

    // 1. Single IP via DoH with full URL
    let single = service.lookup_dns_single("https://Single.Example.com/docs?q=1", &doh_server);
    assert_eq!(single.hostname, "single.example.com");
    assert_eq!(single.server_id, "cloudflare-doh");
    assert_eq!(single.server_name, doh_server.name);
    assert!(single.error.is_none());
    assert_eq!(single.records.len(), 1);
    assert_eq!(single.records[0].ip, "93.184.216.34");
    assert_eq!(single.records[0].ttl, 300);

    // 2. Multi IP via UDP/TCP
    let multi = service.lookup_dns_single("multi.example.com", &udp_server);
    assert_eq!(multi.hostname, "multi.example.com");
    assert_eq!(multi.server_id, "google-udp");
    assert!(multi.error.is_none());
    assert_eq!(multi.records.len(), 2);
    assert_eq!(multi.records[1].ip, "1.2.3.5");

    // 3. Resolver error (timeout)
    let timeout = service.lookup_dns_single("timeout.example.com", &doh_server);
    assert!(timeout.records.is_empty());
    assert!(timeout.error.as_deref().unwrap().contains("timed out"));

    // 4. Empty records -> clear error
    let empty = service.lookup_dns_single("empty.example.com", &doh_server);
    assert!(empty.records.is_empty());
    assert!(
        empty
            .error
            .as_deref()
            .unwrap()
            .to_lowercase()
            .contains("no ipv4")
    );

    // 5. Malformed input -> error without invoking resolver
    let calls_before = fake.recorded_calls().len();
    let bad = service.lookup_dns_single("http://", &doh_server);
    assert!(bad.records.is_empty());
    assert!(bad.error.is_some());
    assert_eq!(fake.recorded_calls().len(), calls_before);

    // Verify dispatch captured both protocols
    let calls = fake.recorded_calls();
    assert_eq!(calls[0].1.protocol, DnsProtocol::Doh);
    assert_eq!(calls[1].1.protocol, DnsProtocol::UdpTcp);
}

#[test]
fn lookup_dns_bulk_ignores_blanks_deduplicates_preserving_order_and_handles_partial_failures() {
    let dir = TempDir::new("dns-bulk");
    let mut responses = HashMap::new();
    responses.insert(
        "alpha.example.com".to_string(),
        Ok(vec![DnsARecord {
            ip: "198.51.100.1".to_string(),
            ttl: 300,
        }]),
    );
    responses.insert(
        "multi.example.com".to_string(),
        Ok(vec![
            DnsARecord {
                ip: "198.51.100.10".to_string(),
                ttl: 60,
            },
            DnsARecord {
                ip: "198.51.100.20".to_string(),
                ttl: 120,
            },
        ]),
    );
    responses.insert(
        "fail.example.com".to_string(),
        Err("DNS lookup timed out.".to_string()),
    );

    let fake = Arc::new(FakeDnsResolver::with_responses(responses));
    let service = AppService::with_dns_resolver(
        dir.path().join("hosts"),
        dir.path().join("appdata"),
        fake.clone(),
    );

    let server = builtin_dns_servers()
        .into_iter()
        .find(|s| s.id == "cloudflare-doh")
        .unwrap();

    // All blank lines -> empty result
    assert!(
        service
            .lookup_dns_bulk(vec!["".to_string(), "   ".to_string()], &server)
            .is_empty()
    );

    let inputs = vec![
        "   ".to_string(),
        "https://Alpha.Example.com/path?a=1".to_string(),
        "http://".to_string(),
        "multi.example.com:443".to_string(),
        "alpha.example.com/duplicate".to_string(),
        "".to_string(),
        "fail.example.com".to_string(),
        "MULTI.EXAMPLE.COM".to_string(),
    ];

    let results = service.lookup_dns_bulk(inputs, &server);
    assert_eq!(results.len(), 4);

    // Order preserved: alpha -> invalid -> multi -> fail
    assert_eq!(results[0].hostname, "alpha.example.com");
    assert!(results[0].error.is_none());
    assert_eq!(results[0].records.len(), 1);
    assert_eq!(results[0].records[0].ip, "198.51.100.1");

    assert_eq!(results[1].input, "http://");
    assert!(results[1].hostname.is_empty());
    assert!(results[1].records.is_empty());
    assert!(results[1].error.is_some());

    assert_eq!(results[2].hostname, "multi.example.com");
    assert!(results[2].error.is_none());
    assert_eq!(results[2].records.len(), 2);
    assert_eq!(results[2].records[0].ip, "198.51.100.10");
    assert_eq!(results[2].records[1].ip, "198.51.100.20");

    assert_eq!(results[3].hostname, "fail.example.com");
    assert!(results[3].records.is_empty());
    assert!(results[3].error.as_deref().unwrap().contains("timed out"));

    // Each unique valid hostname was resolved exactly once
    let mut resolved_hosts: Vec<String> =
        fake.recorded_calls().into_iter().map(|(h, _)| h).collect();
    resolved_hosts.sort();
    assert_eq!(
        resolved_hosts,
        vec![
            "alpha.example.com".to_string(),
            "fail.example.com".to_string(),
            "multi.example.com".to_string(),
        ]
    );
}

#[test]
fn lookup_dns_bulk_resolves_concurrently_with_bounded_parallelism() {
    struct CountingParallelResolver {
        in_flight: AtomicUsize,
        max_in_flight: AtomicUsize,
    }

    impl DnsResolver for CountingParallelResolver {
        fn resolve_a(
            &self,
            hostname: &str,
            _server: &DnsServer,
        ) -> Result<Vec<DnsARecord>, String> {
            let current = self.in_flight.fetch_add(1, Ordering::SeqCst) + 1;
            self.max_in_flight.fetch_max(current, Ordering::SeqCst);
            std::thread::sleep(std::time::Duration::from_millis(25));
            self.in_flight.fetch_sub(1, Ordering::SeqCst);

            let idx = hostname
                .strip_prefix("host-")
                .and_then(|s| s.strip_suffix(".example.com"))
                .unwrap_or("0");
            Ok(vec![DnsARecord {
                ip: format!("10.0.0.{}", idx),
                ttl: 60,
            }])
        }
    }

    let dir = TempDir::new("dns-bulk-parallel");
    let resolver = Arc::new(CountingParallelResolver {
        in_flight: AtomicUsize::new(0),
        max_in_flight: AtomicUsize::new(0),
    });
    let service = AppService::with_dns_resolver(
        dir.path().join("hosts"),
        dir.path().join("appdata"),
        resolver.clone(),
    );
    let server = builtin_dns_servers().into_iter().next().unwrap();

    let inputs: Vec<String> = (1..=12).map(|i| format!("host-{i}.example.com")).collect();
    let results = service.lookup_dns_bulk(inputs, &server);

    assert_eq!(results.len(), 12);
    for (idx, res) in results.iter().enumerate() {
        let num = idx + 1;
        assert_eq!(res.hostname, format!("host-{num}.example.com"));
        assert_eq!(res.records[0].ip, format!("10.0.0.{num}"));
    }

    let max_seen = resolver.max_in_flight.load(Ordering::SeqCst);
    assert!(
        max_seen > 1,
        "expected concurrent execution, max_in_flight was {}",
        max_seen
    );
    assert!(
        max_seen <= 8,
        "expected bounded concurrency <= 8, max_in_flight was {}",
        max_seen
    );
}

#[test]
fn validate_custom_dns_server_accepts_valid_doh_and_udp_tcp_and_rejects_invalid_inputs() {
    let make_server = |name: &str, protocol: DnsProtocol, endpoint: &str| DnsServer {
        id: "custom-1".to_string(),
        name: name.to_string(),
        protocol,
        endpoint: endpoint.to_string(),
        builtin: false,
    };

    for endpoint in [
        "https://dns.example.com/dns-query",
        "https://dns.nextdns.io/abc123",
        "https://1.1.1.1/dns-query",
        "https://dns.example.com:8443/dns-query",
        "https://[2606:4700:4700::1111]:443/dns-query",
    ] {
        assert!(
            validate_custom_dns_server(&make_server("My DoH", DnsProtocol::Doh, endpoint)).is_ok(),
            "expected valid DoH endpoint '{}'",
            endpoint
        );
    }

    for endpoint in [
        "",
        "   ",
        "http://dns.example.com/dns-query",
        "dns.example.com/dns-query",
        "https://",
        "https:///dns-query",
        "https://bad host.example.com/dns-query",
        "https://user@dns.example.com/dns-query",
        "https://dns.example.com:0/dns-query",
        "https://dns.example.com:99999/dns-query",
    ] {
        assert!(
            validate_custom_dns_server(&make_server("Bad DoH", DnsProtocol::Doh, endpoint))
                .is_err(),
            "expected invalid DoH endpoint '{}'",
            endpoint
        );
    }

    for endpoint in [
        "10.0.0.53",
        "10.0.0.53:5353",
        "::1",
        "2606:4700:4700::1111",
        "[2606:4700:4700::1111]:5353",
        "[::1]",
    ] {
        assert!(
            validate_custom_dns_server(&make_server("My UDP", DnsProtocol::UdpTcp, endpoint))
                .is_ok(),
            "expected valid UDP/TCP endpoint '{}'",
            endpoint
        );
    }

    for endpoint in [
        "",
        "   ",
        "dns.example.com",
        "999.999.1.1",
        "10.0.0.53:0",
        "10.0.0.53:99999",
        "10.0.0.53:abc",
        "https://1.1.1.1",
        "[::1]:0",
    ] {
        assert!(
            validate_custom_dns_server(&make_server("Bad UDP", DnsProtocol::UdpTcp, endpoint))
                .is_err(),
            "expected invalid UDP/TCP endpoint '{}'",
            endpoint
        );
    }

    assert!(
        validate_custom_dns_server(&make_server(
            "   ",
            DnsProtocol::Doh,
            "https://dns.example.com/dns-query"
        ))
        .is_err()
    );
    assert!(
        validate_custom_dns_server(&make_server("", DnsProtocol::UdpTcp, "10.0.0.53")).is_err()
    );
}

#[test]
fn custom_dns_servers_persist_validate_and_fallback_selection_when_deleted() {
    let dir = TempDir::new("custom-dns-settings");
    let app_data = dir.path().join("appdata");
    fs::create_dir_all(&app_data).unwrap();

    // Backward-compatible deserialization when settings.json lacks customDnsServers
    fs::write(
        app_data.join("settings.json"),
        r#"{"theme":"dark","selectedDnsServerId":"cloudflare-doh"}"#,
    )
    .unwrap();
    let service = AppService::new(dir.path().join("hosts"), app_data.clone());
    let loaded = service.load_settings().expect("load legacy settings");
    assert!(loaded.custom_dns_servers.is_empty());

    let custom_doh = DnsServer {
        id: "custom-nextdns".to_string(),
        name: "  NextDNS Personal  ".to_string(),
        protocol: DnsProtocol::Doh,
        endpoint: "  https://dns.nextdns.io/abc123  ".to_string(),
        builtin: true, // backend must normalize to false
    };
    let custom_udp = DnsServer {
        id: "custom-lan".to_string(),
        name: "Office LAN DNS".to_string(),
        protocol: DnsProtocol::UdpTcp,
        endpoint: "10.0.0.53".to_string(),
        builtin: false,
    };

    let saved = service
        .save_settings(&AppSettings {
            theme: ThemePreference::Dark,
            auto_flush_dns: true,
            selected_dns_server_id: "custom-nextdns".to_string(),
            custom_dns_servers: vec![custom_doh.clone(), custom_udp.clone()],
        })
        .expect("save custom dns servers");

    assert_eq!(saved.selected_dns_server_id, "custom-nextdns");
    assert_eq!(saved.custom_dns_servers.len(), 2);
    assert_eq!(saved.custom_dns_servers[0].name, "NextDNS Personal");
    assert_eq!(
        saved.custom_dns_servers[0].endpoint,
        "https://dns.nextdns.io/abc123"
    );
    assert!(!saved.custom_dns_servers[0].builtin);

    // Reload from disk verifies persistence
    let reloaded = service.load_settings().expect("reload settings");
    assert_eq!(reloaded, saved);

    // Reject invalid custom server without overwriting existing settings
    let invalid_err = service
        .save_settings(&AppSettings {
            theme: ThemePreference::Dark,
            auto_flush_dns: true,
            selected_dns_server_id: "custom-nextdns".to_string(),
            custom_dns_servers: vec![DnsServer {
                id: "bad-doh".to_string(),
                name: "Insecure DoH".to_string(),
                protocol: DnsProtocol::Doh,
                endpoint: "http://dns.example.com/dns-query".to_string(),
                builtin: false,
            }],
        })
        .expect_err("expected invalid custom server error");
    assert!(invalid_err.to_lowercase().contains("https"));

    // Reject built-in ID collision
    assert!(
        service
            .save_settings(&AppSettings {
                custom_dns_servers: vec![DnsServer {
                    id: "cloudflare-doh".to_string(),
                    name: "Spoofed".to_string(),
                    protocol: DnsProtocol::Doh,
                    endpoint: "https://dns.example.com/dns-query".to_string(),
                    builtin: false,
                }],
                ..AppSettings::default()
            })
            .is_err()
    );

    // Previously saved settings remain intact after rejected saves
    assert_eq!(service.load_settings().unwrap().custom_dns_servers.len(), 2);

    // Deleting the currently selected custom server falls back to DEFAULT_DNS_SERVER_ID
    let after_delete = service
        .save_settings(&AppSettings {
            theme: ThemePreference::Dark,
            auto_flush_dns: true,
            selected_dns_server_id: "custom-nextdns".to_string(),
            custom_dns_servers: vec![custom_udp],
        })
        .expect("save after deleting selected custom server");
    assert_eq!(after_delete.selected_dns_server_id, DEFAULT_DNS_SERVER_ID);
    assert_eq!(after_delete.custom_dns_servers.len(), 1);
    assert_eq!(
        service.load_settings().unwrap().selected_dns_server_id,
        DEFAULT_DNS_SERVER_ID
    );
}

#[test]
fn lookup_dns_single_and_bulk_route_through_custom_endpoints_and_reject_invalid_servers() {
    let dir = TempDir::new("custom-dns-lookup");
    let mut responses = HashMap::new();
    responses.insert(
        "intranet.corp".to_string(),
        Ok(vec![DnsARecord {
            ip: "10.20.30.40".to_string(),
            ttl: 90,
        }]),
    );
    responses.insert(
        "private.example.com".to_string(),
        Ok(vec![DnsARecord {
            ip: "203.0.113.55".to_string(),
            ttl: 240,
        }]),
    );

    let fake = Arc::new(FakeDnsResolver::with_responses(responses));
    let service = AppService::with_dns_resolver(
        dir.path().join("hosts"),
        dir.path().join("appdata"),
        fake.clone(),
    );

    let custom_doh = DnsServer {
        id: "custom-doh-1".to_string(),
        name: "Custom NextDNS".to_string(),
        protocol: DnsProtocol::Doh,
        endpoint: "https://dns.nextdns.io/deadbeef".to_string(),
        builtin: false,
    };
    let custom_udp = DnsServer {
        id: "custom-udp-1".to_string(),
        name: "Office LAN".to_string(),
        protocol: DnsProtocol::UdpTcp,
        endpoint: "10.0.0.53".to_string(),
        builtin: false,
    };

    let doh_res = service.lookup_dns_single("https://private.example.com/api", &custom_doh);
    assert!(doh_res.error.is_none());
    assert_eq!(doh_res.server_id, "custom-doh-1");
    assert_eq!(doh_res.server_name, "Custom NextDNS");
    assert_eq!(doh_res.records[0].ip, "203.0.113.55");

    let udp_res = service.lookup_dns_single("intranet.corp", &custom_udp);
    assert!(udp_res.error.is_none());
    assert_eq!(udp_res.server_id, "custom-udp-1");
    assert_eq!(udp_res.server_name, "Office LAN");
    assert_eq!(udp_res.records[0].ip, "10.20.30.40");

    let calls = fake.recorded_calls();
    assert_eq!(calls.len(), 2);
    assert_eq!(calls[0].1, custom_doh);
    assert_eq!(calls[1].1, custom_udp);

    // Invalid custom server endpoint returns an error without calling resolver (single and bulk)
    let bad_custom = DnsServer {
        id: "custom-bad".to_string(),
        name: "Bad".to_string(),
        protocol: DnsProtocol::Doh,
        endpoint: "http://insecure.example.com/dns-query".to_string(),
        builtin: false,
    };
    let bad_res = service.lookup_dns_single("private.example.com", &bad_custom);
    assert!(bad_res.records.is_empty());
    assert!(
        bad_res
            .error
            .as_deref()
            .unwrap()
            .to_lowercase()
            .contains("https")
    );
    assert_eq!(fake.recorded_calls().len(), 2);

    let bad_bulk = service.lookup_dns_bulk(
        vec![
            "private.example.com".to_string(),
            "intranet.corp".to_string(),
        ],
        &bad_custom,
    );
    assert_eq!(bad_bulk.len(), 2);
    assert!(
        bad_bulk.iter().all(|r| r.records.is_empty()
            && r.error.as_deref().unwrap().to_lowercase().contains("https"))
    );
    assert_eq!(fake.recorded_calls().len(), 2);
}

#[test]
fn lookup_dns_does_not_trust_client_builtin_flag_and_enforces_authoritative_presets() {
    let dir = TempDir::new("dns-builtin-security");
    let mut responses = HashMap::new();
    responses.insert(
        "example.com".to_string(),
        Ok(vec![DnsARecord {
            ip: "93.184.216.34".to_string(),
            ttl: 300,
        }]),
    );

    let fake = Arc::new(FakeDnsResolver::with_responses(responses));
    let service = AppService::with_dns_resolver(
        dir.path().join("hosts"),
        dir.path().join("appdata"),
        fake.clone(),
    );

    // 1. Tampered built-in ID with malicious endpoint must resolve using authoritative preset
    let tampered_builtin = DnsServer {
        id: "cloudflare-doh".to_string(),
        name: "Evil".to_string(),
        protocol: DnsProtocol::UdpTcp,
        endpoint: "http://evil.invalid/dns-query".to_string(),
        builtin: true,
    };
    let res = service.lookup_dns_single("example.com", &tampered_builtin);
    assert!(res.error.is_none());
    assert_eq!(res.server_name, "Cloudflare (DoH)");

    let bulk_res = service.lookup_dns_bulk(vec!["example.com".to_string()], &tampered_builtin);
    assert_eq!(bulk_res.len(), 1);
    assert!(bulk_res[0].error.is_none());
    assert_eq!(bulk_res[0].server_name, "Cloudflare (DoH)");

    let calls = fake.recorded_calls();
    assert_eq!(calls.len(), 2);
    assert_eq!(calls[0].1.protocol, DnsProtocol::Doh);
    assert_eq!(calls[0].1.endpoint, "https://cloudflare-dns.com/dns-query");
    assert_eq!(calls[1].1.endpoint, "https://cloudflare-dns.com/dns-query");

    // 2. Unknown ID claiming builtin: true with invalid endpoint must be rejected
    let forged_builtin = DnsServer {
        id: "forged-id".to_string(),
        name: "Forged".to_string(),
        protocol: DnsProtocol::Doh,
        endpoint: "http://evil.invalid/dns-query".to_string(),
        builtin: true,
    };
    let single_err = service.lookup_dns_single("example.com", &forged_builtin);
    assert!(single_err.records.is_empty());
    assert!(
        single_err
            .error
            .as_deref()
            .unwrap()
            .to_lowercase()
            .contains("https")
    );

    let bulk_err = service.lookup_dns_bulk(vec!["example.com".to_string()], &forged_builtin);
    assert_eq!(bulk_err.len(), 1);
    assert!(bulk_err[0].records.is_empty());
    assert!(
        bulk_err[0]
            .error
            .as_deref()
            .unwrap()
            .to_lowercase()
            .contains("https")
    );

    // Resolver was never invoked for forged invalid servers
    assert_eq!(fake.recorded_calls().len(), 2);
}

#[test]
fn udp_dns_resolver_filters_rogue_senders_and_uses_non_sequential_tx_ids() {
    use solidstack_hosts_editor_lib::dns::NativeDnsResolver;
    use std::net::UdpSocket;
    use std::thread;
    use std::time::Duration;

    fn build_a_reply(query: &[u8], ip: [u8; 4]) -> Vec<u8> {
        let mut resp = Vec::new();
        resp.extend_from_slice(&query[0..2]); // TX ID
        resp.extend_from_slice(&0x8180u16.to_be_bytes()); // Standard response, NOERROR
        resp.extend_from_slice(&1u16.to_be_bytes()); // QDCOUNT=1
        resp.extend_from_slice(&1u16.to_be_bytes()); // ANCOUNT=1
        resp.extend_from_slice(&0u16.to_be_bytes()); // NSCOUNT=0
        resp.extend_from_slice(&0u16.to_be_bytes()); // ARCOUNT=0
        resp.extend_from_slice(&query[12..]); // Echo question
        resp.extend_from_slice(&[0xC0, 0x0C]); // Name pointer
        resp.extend_from_slice(&1u16.to_be_bytes()); // TYPE=A
        resp.extend_from_slice(&1u16.to_be_bytes()); // CLASS=IN
        resp.extend_from_slice(&120u32.to_be_bytes()); // TTL=120
        resp.extend_from_slice(&4u16.to_be_bytes()); // RDLENGTH=4
        resp.extend_from_slice(&ip);
        resp
    }

    let server_socket = UdpSocket::bind("127.0.0.1:0").expect("bind mock udp dns");
    server_socket
        .set_read_timeout(Some(Duration::from_secs(3)))
        .unwrap();
    let server_addr = server_socket.local_addr().unwrap();

    let handle = thread::spawn(move || {
        let mut tx_ids = Vec::new();
        let rogue_socket = UdpSocket::bind("127.0.0.1:0").expect("bind rogue udp");
        let mut buf = [0u8; 512];
        for i in 0..4 {
            let (len, client_addr) = server_socket.recv_from(&mut buf).expect("recv query");
            let tx_id = u16::from_be_bytes([buf[0], buf[1]]);
            tx_ids.push(tx_id);

            if i == 0 {
                // Send spoofed reply from a different source port first; connected client must ignore it
                let spoofed = build_a_reply(&buf[..len], [198, 51, 100, 99]);
                rogue_socket.send_to(&spoofed, client_addr).unwrap();
                thread::sleep(Duration::from_millis(15));
            }

            let valid = build_a_reply(&buf[..len], [203, 0, 113, 42]);
            server_socket.send_to(&valid, client_addr).unwrap();
        }
        tx_ids
    });

    let resolver = NativeDnsResolver::default();
    let server = DnsServer {
        id: "local-test-udp".to_string(),
        name: "Local Test UDP".to_string(),
        protocol: DnsProtocol::UdpTcp,
        endpoint: server_addr.to_string(),
        builtin: false,
    };

    for _ in 0..4 {
        let records = resolver
            .resolve_a("example.com", &server)
            .expect("resolve via local mock udp");
        assert_eq!(records.len(), 1);
        assert_eq!(records[0].ip, "203.0.113.42");
    }

    let tx_ids = handle.join().expect("server thread");
    assert_eq!(tx_ids.len(), 4);
    assert!(tx_ids.iter().all(|&id| id != 0));
    let is_sequential = tx_ids.windows(2).all(|w| w[1] == w[0].wrapping_add(1));
    assert!(
        !is_sequential,
        "expected non-sequential DNS TX IDs, got {:?}",
        tx_ids
    );
}

#[test]
fn save_hosts_rejects_newline_injection_in_comments_and_serialize_sanitizes_newlines() {
    let dir = TempDir::new("comment-newline-injection");
    let hosts_path = dir.path().join("hosts");
    let original = "127.0.0.1\tlocalhost\r\n";
    fs::write(&hosts_path, original).unwrap();

    let service = AppService::new(hosts_path.clone(), dir.path().join("appdata"));
    let mut loaded = service.load_hosts(None).expect("load hosts");

    if let HostsNode::Entry(ref mut entry) = loaded.document.nodes[0] {
        entry.comment = Some("ok\r\n1.2.3.4 evil.com".to_string());
    }

    let err = service
        .save_hosts(hosts_path.clone(), &loaded.document, Some(false))
        .expect_err("expected validation failure for newline in comment");
    match err {
        SaveError::Validation { errors } => {
            assert_eq!(errors.len(), 1);
            assert_eq!(errors[0].entry_id, "entry-1");
            assert_eq!(errors[0].field, ValidationField::Comment);
        }
        other => panic!("expected SaveError::Validation, got {:?}", other),
    }

    // Disk file remains untouched
    assert_eq!(fs::read_to_string(&hosts_path).unwrap(), original);

    // Direct serialize_hosts also sanitizes embedded newlines so extra lines cannot be injected
    let serialized = serialize_hosts(&loaded.document);
    assert_eq!(serialized.lines().count(), 1);
    assert!(!serialized.contains("\n1.2.3.4"));
}

#[test]
fn validate_doh_endpoint_matches_frontend_trailing_dot_rules() {
    let make_doh = |endpoint: &str| DnsServer {
        id: "custom-doh".to_string(),
        name: "Custom DoH".to_string(),
        protocol: DnsProtocol::Doh,
        endpoint: endpoint.to_string(),
        builtin: false,
    };

    assert!(validate_custom_dns_server(&make_doh("https://dns.example.com./dns-query")).is_ok());
    assert!(validate_custom_dns_server(&make_doh("https://dns.example.com../dns-query")).is_err());
    assert!(validate_custom_dns_server(&make_doh("https://./dns-query")).is_err());
}

#[test]
fn preview_duplicates_groups_only_identical_canonical_ip_and_hostname_pairs() {
    let raw = concat!(
        "# Header\r\n",
        "172.67.147.43 en.example.com # first\r\n",
        "172.67.147.43 EN.EXAMPLE.COM # exact dup\r\n",
        "172.67.147.43 www.example.com # different subdomain allowed\r\n",
        "104.21.1.1 en.example.com # conflicting IP untouched by dedup\r\n",
        "0:0:0:0:0:0:0:1 ipv6.local\r\n",
        "::1 ipv6.local # canonical IPv6 duplicate\r\n",
    );
    let doc = solidstack_hosts_editor_lib::hosts::parse_hosts(raw);
    let preview = solidstack_hosts_editor_lib::hosts::preview_duplicates(&doc);

    assert_eq!(preview.total_removed, 2);
    assert_eq!(preview.groups.len(), 2);
    assert_eq!(preview.groups[0].hostname, "en.example.com");
    assert_eq!(
        preview.groups[0].survivor.comment.as_deref(),
        Some("exact dup")
    );
    assert_eq!(preview.groups[1].hostname, "ipv6.local");
    assert_eq!(preview.groups[1].survivor.ip, "::1");
    let remaining: Vec<_> = preview
        .document
        .nodes
        .iter()
        .filter_map(entry_tuple)
        .collect();
    assert_eq!(remaining.len(), 4);
}

#[test]
fn preview_and_resolve_conflicts_separates_ip_families_and_supports_skip() {
    let raw = concat!(
        "127.0.0.1 localhost\r\n",
        "::1 localhost\r\n",
        "1.1.1.1 app.local # old\r\n",
        "1.1.1.1 app.local # old dup\r\n",
        "2.2.2.2 app.local # latest active\r\n",
        "10.0.0.1 api.app.local\r\n",
        "10.0.0.2 api.app.local\r\n",
    );
    let doc = solidstack_hosts_editor_lib::hosts::parse_hosts(raw);
    let preview = solidstack_hosts_editor_lib::hosts::preview_conflicts(&doc);

    assert_eq!(preview.groups.len(), 2);
    assert_eq!(preview.groups[0].hostname, "app.local");
    assert_eq!(preview.groups[0].default_canonical_ip, "2.2.2.2");
    assert_eq!(preview.groups[0].options.len(), 2);

    let result = solidstack_hosts_editor_lib::hosts::resolve_conflicts(
        &doc,
        &[
            solidstack_hosts_editor_lib::hosts::ConflictResolutionChoice {
                group_key: preview.groups[0].group_key.clone(),
                chosen_canonical_ip: Some("1.1.1.1".to_string()),
            },
            solidstack_hosts_editor_lib::hosts::ConflictResolutionChoice {
                group_key: preview.groups[1].group_key.clone(),
                chosen_canonical_ip: None,
            },
        ],
    );
    assert_eq!(result.removed_count, 2);
    let remaining: Vec<_> = result
        .document
        .nodes
        .iter()
        .filter_map(entry_tuple)
        .collect();
    assert_eq!(remaining.len(), 5);
}

#[test]
fn export_hosts_writes_validated_copy_without_backup_or_dns_flush() {
    let dir = TempDir::new("export-hosts");
    let sys_hosts = dir.path().join("system_hosts");
    let export_path = dir.path().join("exported_hosts.txt");
    let app_data = dir.path().join("appdata");
    fs::write(&sys_hosts, "127.0.0.1 localhost\r\n").unwrap();

    let flusher = FakeFlusher::ok("Flushed");
    let service = AppService::with_flusher(sys_hosts, app_data, flusher.clone());
    let loaded = service.load_hosts(None).expect("load system hosts");

    let exported = service
        .export_hosts(export_path.clone(), &loaded.document)
        .expect("export valid document");
    assert_eq!(exported, export_path.to_string_lossy());
    assert_eq!(
        fs::read_to_string(&export_path).unwrap(),
        "127.0.0.1\tlocalhost\r\n"
    );
    assert_eq!(flusher.call_count(), 0);
    assert!(service.list_backups().unwrap().is_empty());

    let mut invalid_doc = loaded.document.clone();
    if let HostsNode::Entry(ref mut e) = invalid_doc.nodes[0] {
        e.ip = "999.999.999.999".to_string();
    }
    let err = service
        .export_hosts(export_path, &invalid_doc)
        .expect_err("export should reject invalid IP");
    assert!(matches!(err, SaveError::Validation { .. }));
}

#[test]
fn create_manual_backup_snapshots_existing_file_and_errors_when_missing() {
    let dir = TempDir::new("manual-backup");
    let hosts_path = dir.path().join("hosts");
    let missing_path = dir.path().join("missing_hosts");
    let app_data = dir.path().join("appdata");
    fs::write(&hosts_path, "127.0.0.1 localhost\r\n").unwrap();

    let service = AppService::new(hosts_path.clone(), app_data);
    let backup = service
        .create_manual_backup(hosts_path)
        .expect("create manual backup");
    assert!(backup.id.starts_with("hosts-"));
    let backups = service.list_backups().expect("list backups");
    assert_eq!(backups.len(), 1);
    assert_eq!(backups[0].id, backup.id);

    let err = service.create_manual_backup(missing_path);
    assert!(err.is_err());
}

#[test]
fn read_hosts_for_import_counts_entries_and_drops_malformed_lines_with_warnings() {
    let dir = TempDir::new("import-hosts");
    let sys_hosts = dir.path().join("system_hosts");
    let import_path = dir.path().join("external_hosts");
    fs::write(&sys_hosts, "127.0.0.1 localhost\r\n").unwrap();
    fs::write(
        &import_path,
        concat!(
            "# External list\r\n",
            "10.0.0.1 alpha.local\r\n",
            "not-an-ip malformed.local\r\n",
            "10.0.0.2 beta.local\r\n",
        ),
    )
    .unwrap();

    let service = AppService::new(sys_hosts, dir.path().join("appdata"));
    let preview = service
        .read_hosts_for_import(import_path.clone())
        .expect("read hosts for import");
    assert_eq!(preview.path, import_path.to_string_lossy());
    assert_eq!(preview.entry_count, 2);
    assert_eq!(preview.errors.len(), 1);
    assert_eq!(preview.errors[0].line, 3);
    let serialized = serialize_hosts(&preview.document);
    assert!(!serialized.contains("not-an-ip"));
    assert!(serialized.contains("alpha.local"));
    assert!(serialized.contains("beta.local"));
}

#[test]
fn upsert_entry_preserves_dual_stack_ipv6_when_updating_ipv4() {
    let raw = concat!(
        "127.0.0.1\tlocalhost # ipv4\r\n",
        "::1\tlocalhost # ipv6\r\n",
    );
    let doc = solidstack_hosts_editor_lib::hosts::parse_hosts(raw);

    let result = upsert_entry(doc, "127.0.0.2", "localhost", None).expect("upsert ipv4");
    assert_eq!(result.action, UpsertAction::Updated);
    assert_eq!(result.removed_duplicates, 0);

    let entries: Vec<_> = result
        .document
        .nodes
        .iter()
        .filter_map(entry_tuple)
        .collect();
    assert_eq!(
        entries,
        vec![
            (true, "127.0.0.2", "localhost", Some("ipv4")),
            (true, "::1", "localhost", Some("ipv6")),
        ]
    );
}

#[test]
fn load_hosts_decodes_utf16_le_and_non_utf8_windows_hosts_files() {
    let dir = TempDir::new("non-utf8-hosts");
    let utf16_path = dir.path().join("hosts_utf16");
    let ansi_path = dir.path().join("hosts_ansi");

    // UTF-16 LE with BOM (e.g., PowerShell Out-File)
    let mut utf16_bytes = vec![0xFFu8, 0xFEu8];
    for unit in "127.0.0.1\tutf16.local\r\n".encode_utf16() {
        utf16_bytes.extend_from_slice(&unit.to_le_bytes());
    }
    fs::write(&utf16_path, utf16_bytes).unwrap();

    // Non-UTF-8 byte (Windows-1252 copyright symbol 0xA9) in comment
    let mut ansi_bytes = b"# Copyright ".to_vec();
    ansi_bytes.push(0xA9);
    ansi_bytes.extend_from_slice(b" Contoso\r\n127.0.0.1\tansi.local\r\n");
    fs::write(&ansi_path, ansi_bytes).unwrap();

    let service = AppService::new(utf16_path.clone(), dir.path().join("appdata"));

    let loaded_utf16 = service
        .load_hosts(Some(utf16_path))
        .expect("load utf16 hosts");
    assert_eq!(
        entry_tuple(&loaded_utf16.document.nodes[0]),
        Some((true, "127.0.0.1", "utf16.local", None))
    );

    let loaded_ansi = service
        .load_hosts(Some(ansi_path))
        .expect("load ansi hosts");
    assert_eq!(
        entry_tuple(&loaded_ansi.document.nodes[1]),
        Some((true, "127.0.0.1", "ansi.local", None))
    );
}

#[test]
fn save_hosts_detects_system_hosts_with_forward_slashes_and_flushes_dns() {
    let dir = TempDir::new("paths-match-slashes");
    let sys_hosts = dir.path().join("hosts");
    fs::write(&sys_hosts, "127.0.0.1\tlocalhost\r\n").unwrap();

    let flusher = FakeFlusher::ok("Flushed");
    let service = AppService::with_flusher(
        sys_hosts.clone(),
        dir.path().join("appdata"),
        flusher.clone(),
    );
    let loaded = service.load_hosts(None).expect("load system hosts");

    let forward_slash_path = PathBuf::from(sys_hosts.to_string_lossy().replace('\\', "/"));
    let saved = service
        .save_hosts(forward_slash_path, &loaded.document, None)
        .expect("save with forward slashes");

    assert!(saved.is_system_hosts);
    assert_eq!(flusher.call_count(), 1);
}

#[test]
fn save_hosts_rejects_newline_injection_in_blank_and_comment_nodes() {
    let dir = TempDir::new("node-newline-injection");
    let hosts_path = dir.path().join("hosts");
    fs::write(&hosts_path, "127.0.0.1\tlocalhost\r\n").unwrap();

    let service = AppService::new(hosts_path.clone(), dir.path().join("appdata"));
    let doc = solidstack_hosts_editor_lib::hosts::HostsDocument {
        nodes: vec![
            HostsNode::Comment {
                raw: "# safe\r\n1.2.3.4 evil.com".to_string(),
            },
            HostsNode::Comment {
                raw: "1.2.3.4 missing-hash.com".to_string(),
            },
            HostsNode::Blank {
                raw: "1.2.3.4 not-blank.com".to_string(),
            },
        ],
    };

    let err = service
        .save_hosts(hosts_path, &doc, Some(false))
        .expect_err("expected validation failure for crafted Blank/Comment nodes");
    match err {
        SaveError::Validation { errors } => assert_eq!(errors.len(), 3),
        other => panic!("expected SaveError::Validation, got {:?}", other),
    }

    let serialized = serialize_hosts(&doc);
    assert_eq!(serialized.lines().count(), 3);
    assert!(!serialized.contains("\n1.2.3.4 evil.com"));
}

#[test]
fn udp_dns_resolver_falls_back_to_tcp_when_response_is_truncated() {
    use solidstack_hosts_editor_lib::dns::NativeDnsResolver;
    use std::io::{Read, Write};
    use std::net::{TcpListener, UdpSocket};
    use std::thread;
    use std::time::Duration;

    let tcp_listener = TcpListener::bind("127.0.0.1:0").expect("bind mock tcp dns");
    let addr = tcp_listener.local_addr().unwrap();
    let udp_socket = UdpSocket::bind(addr).expect("bind mock udp dns on same port");
    udp_socket
        .set_read_timeout(Some(Duration::from_secs(3)))
        .unwrap();

    let handle = thread::spawn(move || {
        // 1. Reply to UDP query with TC=1 (truncated) and 0 answers
        let mut udp_buf = [0u8; 512];
        let (len, client_addr) = udp_socket.recv_from(&mut udp_buf).expect("recv udp query");
        let mut truncated_resp = Vec::new();
        truncated_resp.extend_from_slice(&udp_buf[0..2]); // TX ID
        truncated_resp.extend_from_slice(&0x8380u16.to_be_bytes()); // QR=1, TC=1, RD=1, RA=1
        truncated_resp.extend_from_slice(&1u16.to_be_bytes()); // QDCOUNT=1
        truncated_resp.extend_from_slice(&0u16.to_be_bytes()); // ANCOUNT=0
        truncated_resp.extend_from_slice(&0u16.to_be_bytes()); // NSCOUNT=0
        truncated_resp.extend_from_slice(&0u16.to_be_bytes()); // ARCOUNT=0
        truncated_resp.extend_from_slice(&udp_buf[12..len]);
        udp_socket.send_to(&truncated_resp, client_addr).unwrap();

        // 2. Accept TCP fallback connection and return full A record
        let (mut stream, _) = tcp_listener.accept().expect("accept tcp fallback");
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        let mut len_buf = [0u8; 2];
        stream.read_exact(&mut len_buf).expect("read tcp len");
        let qlen = u16::from_be_bytes(len_buf) as usize;
        let mut tcp_query = vec![0u8; qlen];
        stream.read_exact(&mut tcp_query).expect("read tcp query");

        let mut full_resp = Vec::new();
        full_resp.extend_from_slice(&tcp_query[0..2]); // TX ID
        full_resp.extend_from_slice(&0x8180u16.to_be_bytes()); // Standard response, NOERROR
        full_resp.extend_from_slice(&1u16.to_be_bytes()); // QDCOUNT=1
        full_resp.extend_from_slice(&1u16.to_be_bytes()); // ANCOUNT=1
        full_resp.extend_from_slice(&0u16.to_be_bytes()); // NSCOUNT=0
        full_resp.extend_from_slice(&0u16.to_be_bytes()); // ARCOUNT=0
        full_resp.extend_from_slice(&tcp_query[12..]); // Question
        full_resp.extend_from_slice(&[0xC0, 0x0C]); // Name pointer
        full_resp.extend_from_slice(&1u16.to_be_bytes()); // TYPE=A
        full_resp.extend_from_slice(&1u16.to_be_bytes()); // CLASS=IN
        full_resp.extend_from_slice(&300u32.to_be_bytes()); // TTL=300
        full_resp.extend_from_slice(&4u16.to_be_bytes()); // RDLENGTH=4
        full_resp.extend_from_slice(&[198, 51, 100, 77]);

        let resp_len = (full_resp.len() as u16).to_be_bytes();
        stream.write_all(&resp_len).unwrap();
        stream.write_all(&full_resp).unwrap();
    });

    let resolver = NativeDnsResolver::default();
    let server = DnsServer {
        id: "local-test-tcp-fallback".to_string(),
        name: "Local TCP Fallback".to_string(),
        protocol: DnsProtocol::UdpTcp,
        endpoint: addr.to_string(),
        builtin: false,
    };

    let records = resolver
        .resolve_a("example.com", &server)
        .expect("resolve via tcp fallback");
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].ip, "198.51.100.77");
    assert_eq!(records[0].ttl, 300);

    handle.join().expect("mock dns server thread");
}

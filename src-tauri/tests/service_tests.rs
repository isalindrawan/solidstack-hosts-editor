use host_editor_lib::hosts::{HostEntry, HostsNode, UpsertAction, ValidationField};
use host_editor_lib::service::{AppService, SaveError};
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

    let result = service
        .upsert_host_entry(
            loaded.document,
            "10.0.0.9".to_string(),
            "New-Service.Local".to_string(),
            Some("new service".to_string()),
        )
        .expect("upsert new entry");

    assert_eq!(result.action, UpsertAction::Added);
    assert_eq!(result.removed_duplicates, 0);
    assert_eq!(result.document.nodes.len(), 4);
    assert!(matches!(&result.document.nodes[0], HostsNode::Comment { .. }));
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
    let first = service
        .upsert_host_entry(
            loaded.document,
            "10.0.0.2".to_string(),
            "API.EXAMPLE.COM".to_string(),
            None,
        )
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
    let second = service
        .upsert_host_entry(
            first.document,
            "10.0.0.3".to_string(),
            "api.example.com.".to_string(),
            Some("updated".to_string()),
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

    let result = service
        .upsert_host_entry(
            loaded.document,
            "10.0.0.8".to_string(),
            "STAGING.local".to_string(),
            None,
        )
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

    let result = service
        .upsert_host_entry(
            loaded.document,
            "9.9.9.9".to_string(),
            "dup.local".to_string(),
            Some("fresh".to_string()),
        )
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

    let result = service
        .upsert_host_entry(
            loaded.document,
            "8.8.8.8".to_string(),
            "old.local".to_string(),
            None,
        )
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

    assert!(service
        .upsert_host_entry(
            loaded.document.clone(),
            "   ".to_string(),
            "example.com".to_string(),
            None,
        )
        .is_err());

    assert!(service
        .upsert_host_entry(
            loaded.document,
            "127.0.0.1".to_string(),
            "  .  ".to_string(),
            None,
        )
        .is_err());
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

    let service = AppService::new(hosts_path.clone(), dir.path().join("appdata"));
    let loaded = service.load_hosts(None).expect("load hosts");

    let saved = service
        .save_hosts(hosts_path.clone(), &loaded.document)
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
        .save_hosts(hosts_path.clone(), &loaded.document)
        .expect_err("expected validation failure");

    match err {
        SaveError::Validation { errors } => {
            assert_eq!(errors.len(), 4);
            assert!(errors
                .iter()
                .any(|e| e.entry_id == "entry-1" && e.field == ValidationField::Ip));
            assert!(errors
                .iter()
                .any(|e| e.entry_id == "entry-2" && e.field == ValidationField::Hostname));
            assert!(errors
                .iter()
                .any(|e| e.entry_id == "entry-3" && e.field == ValidationField::Ip));
            assert!(errors
                .iter()
                .any(|e| e.entry_id == "entry-3" && e.field == ValidationField::Hostname));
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
    let upserted = service
        .upsert_host_entry(
            loaded.document,
            "10.10.0.5".to_string(),
            "custom.env.local".to_string(),
            Some("exported".to_string()),
        )
        .expect("upsert");

    let saved = service
        .save_hosts(export_hosts.clone(), &upserted.document)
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

    let serialized = service.serialize_hosts(&loaded.document);
    assert_eq!(serialized, initial);

    let edited_raw = concat!(
        "# Header comment\r\n",
        "\r\n",
        "127.0.0.1\tlocalhost # loopback\r\n",
        "10.0.0.5\tstaging.local # now active\r\n",
        "192.168.1.20\tapp.local web.local # split\r\n",
    );
    let parsed = service.parse_raw_hosts(edited_raw);

    assert!(parsed.errors.is_empty(), "expected no errors, got {:?}", parsed.errors);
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
    let dir = TempDir::new("raw-errors");
    let service = AppService::new(dir.path().join("hosts"), dir.path().join("appdata"));

    let raw = concat!(
        "# Prose comment with 999.999.999.999 is not an error\r\n",
        "\r\n",
        "127.0.0.1\tlocalhost\r\n",
        "999.0.0.1\tbad-ip.local\r\n",
        "10.0.0.1\r\n",
        "10.0.0.2\tbad_host!.local\r\n",
        "# 10.0.0.3\tdisabled-valid.local\r\n",
    );

    let parsed = service.parse_raw_hosts(raw);

    assert_eq!(parsed.errors.len(), 3);
    assert_eq!(parsed.errors[0].line, 4);
    assert!(parsed.errors[0].message.contains("999.0.0.1"));
    assert_eq!(parsed.errors[1].line, 5);
    assert!(parsed.errors[1].message.to_lowercase().contains("hostname"));
    assert_eq!(parsed.errors[2].line, 6);
    assert!(parsed.errors[2].message.contains("bad_host!.local"));
}

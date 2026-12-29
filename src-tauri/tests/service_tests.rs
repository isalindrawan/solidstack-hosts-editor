use host_editor_lib::dns::{
    builtin_dns_servers, decode_a_response, encode_a_query, extract_hostname_from_input,
    DnsARecord, DnsProtocol, DnsResolver, DnsServer, DEFAULT_DNS_SERVER_ID,
};
use host_editor_lib::hosts::{HostEntry, HostsNode, UpsertAction, ValidationField};
use host_editor_lib::service::{AppService, SaveError};
use host_editor_lib::settings::{AppSettings, ThemePreference};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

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

    let presets = service.list_dns_presets();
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
    assert!(empty
        .error
        .as_deref()
        .unwrap()
        .to_lowercase()
        .contains("no ipv4"));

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

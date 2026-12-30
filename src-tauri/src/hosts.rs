use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::net::IpAddr;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HostsDocument {
    pub nodes: Vec<HostsNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum HostsNode {
    Blank { raw: String },
    Comment { raw: String },
    Entry(HostEntry),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct HostEntry {
    pub id: String,
    pub enabled: bool,
    pub ip: String,
    pub hostname: String,
    pub comment: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum UpsertAction {
    Added,
    Updated,
    Reenabled,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UpsertResult {
    pub document: HostsDocument,
    pub entry: HostEntry,
    pub action: UpsertAction,
    pub removed_duplicates: usize,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ValidationField {
    Ip,
    Hostname,
    Comment,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ValidationError {
    pub entry_id: String,
    pub field: ValidationField,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RawSyntaxError {
    pub line: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ParseRawResult {
    pub document: HostsDocument,
    pub errors: Vec<RawSyntaxError>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DedupRemovalReason {
    ExactDuplicate,
    SupersededIp,
    DisabledShadow,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DedupRemovedEntry {
    pub entry: HostEntry,
    pub reason: DedupRemovalReason,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DedupGroup {
    pub hostname: String,
    pub survivor: HostEntry,
    pub removed: Vec<DedupRemovedEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DedupPreview {
    pub groups: Vec<DedupGroup>,
    pub total_removed: usize,
    pub document: HostsDocument,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(rename_all = "lowercase")]
pub enum IpFamily {
    Ipv4,
    Ipv6,
    Other,
}

impl IpFamily {
    pub fn as_str(&self) -> &'static str {
        match self {
            IpFamily::Ipv4 => "ipv4",
            IpFamily::Ipv6 => "ipv6",
            IpFamily::Other => "other",
        }
    }
}

pub fn canonicalize_ip(ip: &str) -> (String, IpFamily) {
    let trimmed = ip.trim();
    match trimmed.parse::<IpAddr>() {
        Ok(IpAddr::V4(v4)) => (v4.to_string(), IpFamily::Ipv4),
        Ok(IpAddr::V6(v6)) => (v6.to_string(), IpFamily::Ipv6),
        Err(_) => (trimmed.to_ascii_lowercase(), IpFamily::Other),
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DuplicateRemovalReason {
    ExactDuplicate,
    DisabledShadow,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateRemovedEntry {
    pub entry: HostEntry,
    pub reason: DuplicateRemovalReason,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub ip: String,
    pub hostname: String,
    pub survivor: HostEntry,
    pub removed: Vec<DuplicateRemovedEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DuplicatesPreview {
    pub groups: Vec<DuplicateGroup>,
    pub total_removed: usize,
    pub document: HostsDocument,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConflictIpOption {
    pub canonical_ip: String,
    pub representative: HostEntry,
    pub entry_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConflictGroup {
    pub group_key: String,
    pub hostname: String,
    pub ip_family: IpFamily,
    pub default_canonical_ip: String,
    pub options: Vec<ConflictIpOption>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConflictsPreview {
    pub groups: Vec<ConflictGroup>,
    pub total_conflicting_entries: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ConflictResolutionChoice {
    pub group_key: String,
    pub chosen_canonical_ip: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ResolveConflictsResult {
    pub document: HostsDocument,
    pub removed_count: usize,
}

pub fn preview_duplicates(document: &HostsDocument) -> DuplicatesPreview {
    let mut group_order: Vec<((String, String), Vec<usize>)> = Vec::new();
    let mut group_slots: HashMap<(String, String), usize> = HashMap::new();

    for (idx, node) in document.nodes.iter().enumerate() {
        if let HostsNode::Entry(entry) = node {
            let (canonical_ip, _) = canonicalize_ip(&entry.ip);
            let norm_host = normalize_hostname(&entry.hostname);
            let key = (canonical_ip, norm_host);
            if let Some(&slot) = group_slots.get(&key) {
                group_order[slot].1.push(idx);
            } else {
                let slot = group_order.len();
                group_slots.insert(key.clone(), slot);
                group_order.push((key, vec![idx]));
            }
        }
    }

    let mut groups = Vec::new();
    let mut removed_indices = HashSet::new();

    for ((canonical_ip, hostname), indices) in group_order {
        if indices.len() <= 1 {
            continue;
        }

        let survivor_idx = indices
            .iter()
            .rev()
            .copied()
            .find(|&idx| matches!(&document.nodes[idx], HostsNode::Entry(e) if e.enabled))
            .unwrap_or_else(|| *indices.last().unwrap());

        let survivor = match &document.nodes[survivor_idx] {
            HostsNode::Entry(entry) => entry.clone(),
            _ => unreachable!("group indices only reference Entry nodes"),
        };

        let mut removed = Vec::with_capacity(indices.len() - 1);
        for idx in indices {
            if idx == survivor_idx {
                continue;
            }
            removed_indices.insert(idx);
            if let HostsNode::Entry(entry) = &document.nodes[idx] {
                let reason = if survivor.enabled && !entry.enabled {
                    DuplicateRemovalReason::DisabledShadow
                } else {
                    DuplicateRemovalReason::ExactDuplicate
                };
                removed.push(DuplicateRemovedEntry {
                    entry: entry.clone(),
                    reason,
                });
            }
        }

        groups.push(DuplicateGroup {
            ip: canonical_ip,
            hostname,
            survivor,
            removed,
        });
    }

    let kept_nodes = document
        .nodes
        .iter()
        .enumerate()
        .filter(|(idx, _)| !removed_indices.contains(idx))
        .map(|(_, node)| node.clone())
        .collect();

    DuplicatesPreview {
        groups,
        total_removed: removed_indices.len(),
        document: HostsDocument { nodes: kept_nodes },
    }
}

pub fn preview_conflicts(document: &HostsDocument) -> ConflictsPreview {
    let mut group_order: Vec<((String, IpFamily), Vec<usize>)> = Vec::new();
    let mut group_slots: HashMap<(String, IpFamily), usize> = HashMap::new();

    for (idx, node) in document.nodes.iter().enumerate() {
        if let HostsNode::Entry(entry) = node {
            let (_, family) = canonicalize_ip(&entry.ip);
            let norm_host = normalize_hostname(&entry.hostname);
            let key = (norm_host, family);
            if let Some(&slot) = group_slots.get(&key) {
                group_order[slot].1.push(idx);
            } else {
                let slot = group_order.len();
                group_slots.insert(key.clone(), slot);
                group_order.push((key, vec![idx]));
            }
        }
    }

    let mut groups = Vec::new();
    let mut total_conflicting_entries = 0;

    for ((hostname, ip_family), indices) in group_order {
        let mut ip_order: Vec<(String, Vec<usize>)> = Vec::new();
        let mut ip_slots: HashMap<String, usize> = HashMap::new();

        for &idx in &indices {
            if let HostsNode::Entry(entry) = &document.nodes[idx] {
                let (canonical_ip, _) = canonicalize_ip(&entry.ip);
                if let Some(&slot) = ip_slots.get(&canonical_ip) {
                    ip_order[slot].1.push(idx);
                } else {
                    let slot = ip_order.len();
                    ip_slots.insert(canonical_ip.clone(), slot);
                    ip_order.push((canonical_ip, vec![idx]));
                }
            }
        }

        if ip_order.len() <= 1 {
            continue;
        }

        total_conflicting_entries += indices.len();

        let default_idx = indices
            .iter()
            .rev()
            .copied()
            .find(|&idx| matches!(&document.nodes[idx], HostsNode::Entry(e) if e.enabled))
            .unwrap_or_else(|| *indices.last().unwrap());

        let default_canonical_ip = match &document.nodes[default_idx] {
            HostsNode::Entry(entry) => canonicalize_ip(&entry.ip).0,
            _ => unreachable!("group indices only reference Entry nodes"),
        };

        let mut options = Vec::with_capacity(ip_order.len());
        for (canonical_ip, ip_indices) in ip_order {
            let rep_idx = ip_indices
                .iter()
                .rev()
                .copied()
                .find(|&idx| matches!(&document.nodes[idx], HostsNode::Entry(e) if e.enabled))
                .unwrap_or_else(|| *ip_indices.last().unwrap());

            let representative = match &document.nodes[rep_idx] {
                HostsNode::Entry(entry) => entry.clone(),
                _ => unreachable!("ip indices only reference Entry nodes"),
            };

            let entry_ids = ip_indices
                .iter()
                .filter_map(|&idx| match &document.nodes[idx] {
                    HostsNode::Entry(e) => Some(e.id.clone()),
                    _ => None,
                })
                .collect();

            options.push(ConflictIpOption {
                canonical_ip,
                representative,
                entry_ids,
            });
        }

        let group_key = format!("{}:{}", hostname, ip_family.as_str());
        groups.push(ConflictGroup {
            group_key,
            hostname,
            ip_family,
            default_canonical_ip,
            options,
        });
    }

    ConflictsPreview {
        groups,
        total_conflicting_entries,
    }
}

pub fn resolve_conflicts(
    document: &HostsDocument,
    choices: &[ConflictResolutionChoice],
) -> ResolveConflictsResult {
    let preview = preview_conflicts(document);
    let choice_map: HashMap<&str, Option<&str>> = choices
        .iter()
        .map(|c| (c.group_key.as_str(), c.chosen_canonical_ip.as_deref()))
        .collect();

    let mut removed_ids: HashSet<String> = HashSet::new();

    for group in &preview.groups {
        let Some(Some(chosen_raw)) = choice_map.get(group.group_key.as_str()) else {
            continue;
        };
        let (chosen_canonical, _) = canonicalize_ip(chosen_raw);
        let Some(chosen_option) = group
            .options
            .iter()
            .find(|opt| opt.canonical_ip == chosen_canonical)
        else {
            continue;
        };

        let survivor_id = &chosen_option.representative.id;
        for opt in &group.options {
            for id in &opt.entry_ids {
                if id != survivor_id {
                    removed_ids.insert(id.clone());
                }
            }
        }
    }

    let kept_nodes = document
        .nodes
        .iter()
        .filter(|node| match node {
            HostsNode::Entry(e) => !removed_ids.contains(&e.id),
            _ => true,
        })
        .cloned()
        .collect();

    ResolveConflictsResult {
        document: HostsDocument { nodes: kept_nodes },
        removed_count: removed_ids.len(),
    }
}

pub fn preview_deduplication(document: &HostsDocument) -> DedupPreview {
    let mut group_order: Vec<(String, Vec<usize>)> = Vec::new();
    let mut group_slots: HashMap<String, usize> = HashMap::new();

    for (idx, node) in document.nodes.iter().enumerate() {
        if let HostsNode::Entry(entry) = node {
            let normalized = normalize_hostname(&entry.hostname);
            if let Some(&slot) = group_slots.get(&normalized) {
                group_order[slot].1.push(idx);
            } else {
                let slot = group_order.len();
                group_slots.insert(normalized.clone(), slot);
                group_order.push((normalized, vec![idx]));
            }
        }
    }

    let mut groups = Vec::new();
    let mut removed_indices = HashSet::new();

    for (hostname, indices) in group_order {
        if indices.len() <= 1 {
            continue;
        }

        let survivor_idx = indices
            .iter()
            .rev()
            .copied()
            .find(|&idx| matches!(&document.nodes[idx], HostsNode::Entry(e) if e.enabled))
            .unwrap_or_else(|| *indices.last().unwrap());

        let survivor = match &document.nodes[survivor_idx] {
            HostsNode::Entry(entry) => entry.clone(),
            _ => unreachable!("group indices only reference Entry nodes"),
        };

        let mut removed = Vec::with_capacity(indices.len() - 1);
        for idx in indices {
            if idx == survivor_idx {
                continue;
            }
            removed_indices.insert(idx);
            if let HostsNode::Entry(entry) = &document.nodes[idx] {
                let reason = if survivor.enabled && !entry.enabled {
                    DedupRemovalReason::DisabledShadow
                } else if entry.ip.trim().eq_ignore_ascii_case(survivor.ip.trim()) {
                    DedupRemovalReason::ExactDuplicate
                } else {
                    DedupRemovalReason::SupersededIp
                };
                removed.push(DedupRemovedEntry {
                    entry: entry.clone(),
                    reason,
                });
            }
        }

        groups.push(DedupGroup {
            hostname,
            survivor,
            removed,
        });
    }

    let kept_nodes = document
        .nodes
        .iter()
        .enumerate()
        .filter(|(idx, _)| !removed_indices.contains(idx))
        .map(|(_, node)| node.clone())
        .collect();

    DedupPreview {
        groups,
        total_removed: removed_indices.len(),
        document: HostsDocument { nodes: kept_nodes },
    }
}

pub fn validate_document(document: &HostsDocument) -> Vec<ValidationError> {
    let mut errors = Vec::new();

    for node in &document.nodes {
        if let HostsNode::Entry(entry) = node {
            let ip = entry.ip.trim();
            if ip.is_empty() {
                errors.push(ValidationError {
                    entry_id: entry.id.clone(),
                    field: ValidationField::Ip,
                    message: "IP address is required.".to_string(),
                });
            } else if ip.parse::<IpAddr>().is_err() {
                errors.push(ValidationError {
                    entry_id: entry.id.clone(),
                    field: ValidationField::Ip,
                    message: format!("Invalid IP address '{}'.", ip),
                });
            }

            let hostname = entry.hostname.trim();
            if hostname.is_empty() {
                errors.push(ValidationError {
                    entry_id: entry.id.clone(),
                    field: ValidationField::Hostname,
                    message: "Hostname is required.".to_string(),
                });
            } else if !is_valid_hostname(hostname) {
                errors.push(ValidationError {
                    entry_id: entry.id.clone(),
                    field: ValidationField::Hostname,
                    message: format!("Invalid hostname '{}'.", hostname),
                });
            }

            if let Some(comment) = entry.comment.as_deref() {
                if comment.contains('\r') || comment.contains('\n') {
                    errors.push(ValidationError {
                        entry_id: entry.id.clone(),
                        field: ValidationField::Comment,
                        message: "Comment cannot contain line breaks.".to_string(),
                    });
                }
            }
        }
    }

    errors
}

pub fn serialize_hosts(document: &HostsDocument) -> String {
    if document.nodes.is_empty() {
        return String::new();
    }

    let mut out = String::new();
    for node in &document.nodes {
        match node {
            HostsNode::Blank { raw } | HostsNode::Comment { raw } => {
                out.push_str(raw);
            }
            HostsNode::Entry(entry) => {
                if !entry.enabled {
                    out.push_str("# ");
                }
                out.push_str(entry.ip.trim());
                out.push('\t');
                out.push_str(entry.hostname.trim());
                if let Some(comment) = entry
                    .comment
                    .as_deref()
                    .map(str::trim)
                    .filter(|c| !c.is_empty())
                {
                    let sanitized: String = comment
                        .chars()
                        .map(|ch| if ch == '\r' || ch == '\n' { ' ' } else { ch })
                        .collect();
                    let sanitized = sanitized.trim();
                    if !sanitized.is_empty() {
                        out.push_str(" # ");
                        out.push_str(sanitized);
                    }
                }
            }
        }
        out.push_str("\r\n");
    }

    out
}

pub fn normalize_hostname(hostname: &str) -> String {
    hostname.trim().trim_end_matches('.').to_ascii_lowercase()
}

pub fn upsert_entry(
    mut document: HostsDocument,
    ip: &str,
    hostname: &str,
    comment: Option<&str>,
) -> Result<UpsertResult, String> {
    let trimmed_ip = ip.trim();
    if trimmed_ip.is_empty() {
        return Err("IP address is required.".to_string());
    }

    let normalized_host = normalize_hostname(hostname);
    if normalized_host.is_empty() {
        return Err("Hostname is required.".to_string());
    }

    let trimmed_comment = comment
        .map(str::trim)
        .filter(|c| !c.is_empty())
        .map(ToString::to_string);

    let mut matching_indices = Vec::new();
    let mut last_active_index = None;

    for (idx, node) in document.nodes.iter().enumerate() {
        if let HostsNode::Entry(entry) = node {
            if normalize_hostname(&entry.hostname) == normalized_host {
                matching_indices.push(idx);
                if entry.enabled {
                    last_active_index = Some(idx);
                }
            }
        }
    }

    if matching_indices.is_empty() {
        let entry = HostEntry {
            id: next_entry_id(&document.nodes),
            enabled: true,
            ip: trimmed_ip.to_string(),
            hostname: normalized_host,
            comment: trimmed_comment,
        };
        document.nodes.push(HostsNode::Entry(entry.clone()));
        return Ok(UpsertResult {
            document,
            entry,
            action: UpsertAction::Added,
            removed_duplicates: 0,
        });
    }

    let survivor_index = last_active_index.unwrap_or_else(|| *matching_indices.last().unwrap());
    let removed_duplicates = matching_indices.len() - 1;
    let action = if last_active_index.is_some() {
        UpsertAction::Updated
    } else {
        UpsertAction::Reenabled
    };

    let mut updated_entry: Option<HostEntry> = None;
    let mut next_nodes = Vec::with_capacity(document.nodes.len() - removed_duplicates);

    for (idx, node) in document.nodes.into_iter().enumerate() {
        if idx == survivor_index {
            if let HostsNode::Entry(mut entry) = node {
                entry.ip = trimmed_ip.to_string();
                entry.enabled = true;
                if let Some(ref c) = trimmed_comment {
                    entry.comment = Some(c.clone());
                }
                updated_entry = Some(entry.clone());
                next_nodes.push(HostsNode::Entry(entry));
            }
        } else if !matching_indices.contains(&idx) {
            next_nodes.push(node);
        }
    }

    Ok(UpsertResult {
        document: HostsDocument { nodes: next_nodes },
        entry: updated_entry.expect("survivor entry exists"),
        action,
        removed_duplicates,
    })
}

fn next_entry_id(nodes: &[HostsNode]) -> String {
    let max_id = nodes
        .iter()
        .filter_map(|node| match node {
            HostsNode::Entry(entry) => entry
                .id
                .strip_prefix("entry-")
                .and_then(|num| num.parse::<usize>().ok()),
            _ => None,
        })
        .max()
        .unwrap_or(0);
    format!("entry-{}", max_id + 1)
}

pub fn parse_hosts(raw_text: &str) -> HostsDocument {
    parse_raw_hosts(raw_text).document
}

pub fn parse_raw_hosts(raw_text: &str) -> ParseRawResult {
    parse_raw_hosts_inner(raw_text, true)
}

pub fn parse_hosts_for_import(raw_text: &str) -> ParseRawResult {
    parse_raw_hosts_inner(raw_text, false)
}

fn parse_raw_hosts_inner(raw_text: &str, keep_malformed_as_comment: bool) -> ParseRawResult {
    let text = raw_text.strip_prefix('\u{feff}').unwrap_or(raw_text);
    let mut nodes = Vec::new();
    let mut errors = Vec::new();
    let mut next_id: usize = 1;

    for (idx, line) in text.lines().enumerate() {
        let line_number = idx + 1;

        if line.trim().is_empty() {
            nodes.push(HostsNode::Blank {
                raw: line.to_string(),
            });
            continue;
        }

        let trimmed_start = line.trim_start();
        if let Some(after_hash) = trimmed_start.strip_prefix('#') {
            if let Ok(entries) = parse_entry_line(after_hash, false, &mut next_id) {
                nodes.extend(entries.into_iter().map(HostsNode::Entry));
            } else {
                nodes.push(HostsNode::Comment {
                    raw: line.to_string(),
                });
            }
            continue;
        }

        match parse_entry_line(trimmed_start, true, &mut next_id) {
            Ok(entries) => nodes.extend(entries.into_iter().map(HostsNode::Entry)),
            Err(message) => {
                errors.push(RawSyntaxError {
                    line: line_number,
                    message,
                });
                if keep_malformed_as_comment {
                    nodes.push(HostsNode::Comment {
                        raw: line.to_string(),
                    });
                }
            }
        }
    }

    ParseRawResult {
        document: HostsDocument { nodes },
        errors,
    }
}

fn parse_entry_line(
    content: &str,
    enabled: bool,
    next_id: &mut usize,
) -> Result<Vec<HostEntry>, String> {
    let (body, comment) = match content.split_once('#') {
        Some((b, c)) => {
            let trimmed = c.trim();
            let comment = if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            };
            (b, comment)
        }
        None => (content, None),
    };

    let mut tokens = body.split_whitespace();
    let Some(ip_token) = tokens.next() else {
        return Err("Missing IP address.".to_string());
    };
    if ip_token.parse::<IpAddr>().is_err() {
        return Err(format!("Invalid IP address '{}'.", ip_token));
    }

    let hostnames: Vec<&str> = tokens.collect();
    if hostnames.is_empty() {
        return Err("Missing hostname after IP address.".to_string());
    }
    if let Some(invalid_host) = hostnames.iter().find(|h| !is_valid_hostname(h)) {
        return Err(format!("Invalid hostname '{}'.", invalid_host));
    }

    let entries = hostnames
        .into_iter()
        .map(|hostname| {
            let id = format!("entry-{}", *next_id);
            *next_id += 1;
            HostEntry {
                id,
                enabled,
                ip: ip_token.to_string(),
                hostname: hostname.to_string(),
                comment: comment.clone(),
            }
        })
        .collect();

    Ok(entries)
}

pub fn is_valid_hostname(hostname: &str) -> bool {
    if hostname.is_empty() || hostname.len() > 253 {
        return false;
    }

    hostname.split('.').all(|label| {
        if label.is_empty() || label.len() > 63 {
            return false;
        }
        let bytes = label.as_bytes();
        if !bytes[0].is_ascii_alphanumeric() || !bytes[bytes.len() - 1].is_ascii_alphanumeric() {
            return false;
        }
        bytes
            .iter()
            .all(|b| b.is_ascii_alphanumeric() || *b == b'-')
    })
}

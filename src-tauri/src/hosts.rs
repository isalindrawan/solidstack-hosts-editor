use serde::{Deserialize, Serialize};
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

pub fn parse_hosts(raw_text: &str) -> HostsDocument {
    let text = raw_text.strip_prefix('\u{feff}').unwrap_or(raw_text);
    let mut nodes = Vec::new();
    let mut next_id: usize = 1;

    for line in text.lines() {
        if line.trim().is_empty() {
            nodes.push(HostsNode::Blank {
                raw: line.to_string(),
            });
            continue;
        }

        let trimmed_start = line.trim_start();
        if let Some(after_hash) = trimmed_start.strip_prefix('#') {
            if let Some(entries) = parse_entry_line(after_hash, false, &mut next_id) {
                nodes.extend(entries.into_iter().map(HostsNode::Entry));
            } else {
                nodes.push(HostsNode::Comment {
                    raw: line.to_string(),
                });
            }
            continue;
        }

        if let Some(entries) = parse_entry_line(trimmed_start, true, &mut next_id) {
            nodes.extend(entries.into_iter().map(HostsNode::Entry));
        } else {
            nodes.push(HostsNode::Comment {
                raw: line.to_string(),
            });
        }
    }

    HostsDocument { nodes }
}

fn parse_entry_line(content: &str, enabled: bool, next_id: &mut usize) -> Option<Vec<HostEntry>> {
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
    let ip_token = tokens.next()?;
    ip_token.parse::<IpAddr>().ok()?;

    let hostnames: Vec<&str> = tokens.collect();
    if hostnames.is_empty() || !hostnames.iter().all(|h| is_valid_hostname(h)) {
        return None;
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

    Some(entries)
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

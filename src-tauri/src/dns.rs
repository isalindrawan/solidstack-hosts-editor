use crate::hosts::is_valid_hostname;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::collections::hash_map::RandomState;
use std::hash::BuildHasher;
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream, ToSocketAddrs, UdpSocket};
use std::time::{Duration, Instant};

pub const DEFAULT_DNS_SERVER_ID: &str = "cloudflare-doh";
const DEFAULT_DNS_TIMEOUT: Duration = Duration::from_secs(5);
const MAX_UDP_PACKET_SIZE: usize = 4096;

fn random_tx_id() -> u16 {
    let hash = RandomState::new().hash_one(Instant::now());
    let id = (hash as u16) ^ ((hash >> 16) as u16);
    if id == 0 { 1 } else { id }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DnsProtocol {
    Doh,
    UdpTcp,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DnsServer {
    pub id: String,
    pub name: String,
    pub protocol: DnsProtocol,
    pub endpoint: String,
    pub builtin: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DnsARecord {
    pub ip: String,
    pub ttl: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DnsLookupResult {
    pub input: String,
    pub hostname: String,
    pub records: Vec<DnsARecord>,
    pub server_id: String,
    pub server_name: String,
    pub error: Option<String>,
}

pub fn builtin_dns_servers() -> Vec<DnsServer> {
    vec![
        DnsServer {
            id: "cloudflare-doh".to_string(),
            name: "Cloudflare (DoH)".to_string(),
            protocol: DnsProtocol::Doh,
            endpoint: "https://cloudflare-dns.com/dns-query".to_string(),
            builtin: true,
        },
        DnsServer {
            id: "google-doh".to_string(),
            name: "Google (DoH)".to_string(),
            protocol: DnsProtocol::Doh,
            endpoint: "https://dns.google/dns-query".to_string(),
            builtin: true,
        },
        DnsServer {
            id: "quad9-doh".to_string(),
            name: "Quad9 (DoH)".to_string(),
            protocol: DnsProtocol::Doh,
            endpoint: "https://dns.quad9.net/dns-query".to_string(),
            builtin: true,
        },
        DnsServer {
            id: "adguard-doh".to_string(),
            name: "AdGuard (DoH)".to_string(),
            protocol: DnsProtocol::Doh,
            endpoint: "https://dns.adguard-dns.com/dns-query".to_string(),
            builtin: true,
        },
        DnsServer {
            id: "cloudflare-udp".to_string(),
            name: "Cloudflare (UDP/TCP)".to_string(),
            protocol: DnsProtocol::UdpTcp,
            endpoint: "1.1.1.1:53".to_string(),
            builtin: true,
        },
        DnsServer {
            id: "google-udp".to_string(),
            name: "Google (UDP/TCP)".to_string(),
            protocol: DnsProtocol::UdpTcp,
            endpoint: "8.8.8.8:53".to_string(),
            builtin: true,
        },
        DnsServer {
            id: "quad9-udp".to_string(),
            name: "Quad9 (UDP/TCP)".to_string(),
            protocol: DnsProtocol::UdpTcp,
            endpoint: "9.9.9.9:53".to_string(),
            builtin: true,
        },
        DnsServer {
            id: "adguard-udp".to_string(),
            name: "AdGuard (UDP/TCP)".to_string(),
            protocol: DnsProtocol::UdpTcp,
            endpoint: "94.140.14.14:53".to_string(),
            builtin: true,
        },
    ]
}

pub fn validate_custom_dns_server(server: &DnsServer) -> Result<(), String> {
    if server.name.trim().is_empty() {
        return Err("Server name is required.".to_string());
    }

    let endpoint = server.endpoint.trim();
    if endpoint.is_empty() {
        return Err("Server endpoint is required.".to_string());
    }

    match server.protocol {
        DnsProtocol::Doh => validate_doh_endpoint(endpoint),
        DnsProtocol::UdpTcp => validate_udp_tcp_endpoint(endpoint),
    }
}

fn validate_doh_endpoint(endpoint: &str) -> Result<(), String> {
    if endpoint.len() <= 8 || !endpoint[..8].eq_ignore_ascii_case("https://") {
        return Err("DoH endpoint must be an HTTPS URL starting with https://.".to_string());
    }
    if endpoint.chars().any(char::is_whitespace) {
        return Err("DoH endpoint cannot contain spaces.".to_string());
    }

    let rest = &endpoint[8..];
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    if authority.is_empty() || authority.contains('@') {
        return Err("DoH endpoint must include a valid host.".to_string());
    }

    if let Some(after_open) = authority.strip_prefix('[') {
        let Some((ipv6_str, remainder)) = after_open.split_once(']') else {
            return Err("Malformed IPv6 host in DoH endpoint.".to_string());
        };
        if ipv6_str.parse::<Ipv6Addr>().is_err() {
            return Err("Invalid IPv6 host in DoH endpoint.".to_string());
        }
        if !remainder.is_empty() {
            let Some(port_str) = remainder.strip_prefix(':') else {
                return Err("Malformed port in DoH endpoint.".to_string());
            };
            validate_port(port_str)?;
        }
        return Ok(());
    }

    let host = if let Some((host_part, port_str)) = authority.split_once(':') {
        validate_port(port_str)?;
        host_part
    } else {
        authority
    };

    let normalized_host = host.strip_suffix('.').unwrap_or(host);
    if normalized_host.is_empty()
        || (host.parse::<Ipv4Addr>().is_err() && !is_valid_hostname(normalized_host))
    {
        return Err(format!("Invalid host '{}' in DoH endpoint.", host));
    }

    Ok(())
}

fn validate_udp_tcp_endpoint(endpoint: &str) -> Result<(), String> {
    if let Ok(addr) = endpoint.parse::<SocketAddr>() {
        if addr.port() == 0 {
            return Err("Port must be between 1 and 65535.".to_string());
        }
        return Ok(());
    }

    if endpoint.parse::<IpAddr>().is_ok() {
        return Ok(());
    }

    if let Some(inner) = endpoint.strip_prefix('[').and_then(|s| s.strip_suffix(']'))
        && inner.parse::<Ipv6Addr>().is_ok()
    {
        return Ok(());
    }

    Err(
        "UDP/TCP endpoint must be a valid IPv4 or IPv6 address with optional :port (e.g. 1.1.1.1 or 1.1.1.1:53)."
            .to_string(),
    )
}

fn validate_port(port_str: &str) -> Result<u16, String> {
    match port_str.parse::<u16>() {
        Ok(port) if port > 0 => Ok(port),
        _ => Err("Port must be between 1 and 65535.".to_string()),
    }
}

pub fn extract_hostname_from_input(input: &str) -> Result<String, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("Enter a URL or domain name.".to_string());
    }

    let without_scheme = if let Some((scheme, rest)) = trimmed.split_once("://") {
        let lower_scheme = scheme.to_ascii_lowercase();
        if lower_scheme != "http" && lower_scheme != "https" {
            return Err(format!(
                "Unsupported URL scheme '{}'. Use http://, https://, or a bare domain.",
                scheme
            ));
        }
        rest
    } else {
        trimmed
    };

    let authority = without_scheme
        .split(['/', '?', '#'])
        .next()
        .unwrap_or("")
        .trim();

    if authority.is_empty() {
        return Err("Could not extract a hostname from the input.".to_string());
    }

    if authority.contains(char::is_whitespace) || authority.contains('@') {
        return Err(format!("Malformed URL or hostname '{}'.", trimmed));
    }

    let host_part = if let Some((host, port_str)) = authority.split_once(':') {
        if port_str.is_empty() || port_str.parse::<u16>().is_err() {
            return Err(format!("Invalid port in '{}'.", trimmed));
        }
        host
    } else {
        authority
    };

    if host_part.contains("..") {
        return Err(format!("Invalid hostname '{}'.", host_part));
    }

    let normalized = host_part
        .strip_suffix('.')
        .unwrap_or(host_part)
        .to_ascii_lowercase();

    if normalized.is_empty() {
        return Err("Could not extract a hostname from the input.".to_string());
    }

    if normalized.parse::<IpAddr>().is_ok() {
        return Err(format!(
            "'{}' is already an IP address, not a domain name.",
            normalized
        ));
    }

    if !is_valid_hostname(&normalized) {
        return Err(format!("Invalid hostname '{}'.", normalized));
    }

    Ok(normalized)
}

pub fn encode_a_query(hostname: &str, tx_id: u16) -> Result<Vec<u8>, String> {
    let clean = hostname.trim().trim_end_matches('.');
    if !is_valid_hostname(clean) {
        return Err(format!("Invalid hostname '{}'.", hostname));
    }

    let mut packet = Vec::with_capacity(12 + clean.len() + 6);
    packet.extend_from_slice(&tx_id.to_be_bytes());
    packet.extend_from_slice(&0x0100u16.to_be_bytes()); // Standard query, RD=1
    packet.extend_from_slice(&1u16.to_be_bytes()); // QDCOUNT=1
    packet.extend_from_slice(&0u16.to_be_bytes()); // ANCOUNT=0
    packet.extend_from_slice(&0u16.to_be_bytes()); // NSCOUNT=0
    packet.extend_from_slice(&0u16.to_be_bytes()); // ARCOUNT=0

    for label in clean.split('.') {
        packet.push(label.len() as u8);
        packet.extend_from_slice(label.as_bytes());
    }
    packet.push(0); // Root label
    packet.extend_from_slice(&1u16.to_be_bytes()); // QTYPE=A
    packet.extend_from_slice(&1u16.to_be_bytes()); // QCLASS=IN

    Ok(packet)
}

pub fn decode_a_response(
    packet: &[u8],
    expected_tx_id: Option<u16>,
) -> Result<(Vec<DnsARecord>, bool), String> {
    if packet.len() < 12 {
        return Err("Malformed DNS response: packet too short.".to_string());
    }

    let tx_id = u16::from_be_bytes([packet[0], packet[1]]);
    if let Some(expected) = expected_tx_id
        && tx_id != expected
    {
        return Err("DNS response transaction ID mismatch.".to_string());
    }

    let flags = u16::from_be_bytes([packet[2], packet[3]]);
    let is_response = (flags & 0x8000) != 0;
    if !is_response {
        return Err("Malformed DNS response: QR bit not set.".to_string());
    }

    let truncated = (flags & 0x0200) != 0;
    let rcode = flags & 0x000F;
    match rcode {
        0 => {}
        1 => return Err("DNS server reported format error (FORMERR).".to_string()),
        2 => return Err("DNS server failure (SERVFAIL).".to_string()),
        3 => return Err("Domain not found (NXDOMAIN).".to_string()),
        4 => return Err("DNS query type not implemented by server.".to_string()),
        5 => return Err("DNS query refused by server (REFUSED).".to_string()),
        other => return Err(format!("DNS server returned error code {}.", other)),
    }

    let qdcount = u16::from_be_bytes([packet[4], packet[5]]) as usize;
    let ancount = u16::from_be_bytes([packet[6], packet[7]]) as usize;

    let mut offset = 12usize;
    for _ in 0..qdcount {
        offset = skip_dns_name(packet, offset)?;
        if offset + 4 > packet.len() {
            return Err("Malformed DNS response: truncated question section.".to_string());
        }
        offset += 4; // QTYPE + QCLASS
    }

    let mut records = Vec::new();
    let mut seen_ips = HashSet::new();
    for _ in 0..ancount {
        offset = skip_dns_name(packet, offset)?;
        if offset + 10 > packet.len() {
            if truncated {
                return Ok((records, true));
            }
            return Err("Malformed DNS response: truncated answer header.".to_string());
        }
        let rtype = u16::from_be_bytes([packet[offset], packet[offset + 1]]);
        let rclass = u16::from_be_bytes([packet[offset + 2], packet[offset + 3]]);
        let ttl = u32::from_be_bytes([
            packet[offset + 4],
            packet[offset + 5],
            packet[offset + 6],
            packet[offset + 7],
        ]);
        let rdlength = u16::from_be_bytes([packet[offset + 8], packet[offset + 9]]) as usize;
        offset += 10;

        if offset + rdlength > packet.len() {
            if truncated {
                return Ok((records, true));
            }
            return Err("Malformed DNS response: truncated answer data.".to_string());
        }

        if rtype == 1 && rclass == 1 && rdlength == 4 {
            let ip = Ipv4Addr::new(
                packet[offset],
                packet[offset + 1],
                packet[offset + 2],
                packet[offset + 3],
            )
            .to_string();
            if seen_ips.insert(ip.clone()) {
                records.push(DnsARecord { ip, ttl });
            }
        }
        offset += rdlength;
    }

    Ok((records, truncated))
}

fn skip_dns_name(packet: &[u8], mut offset: usize) -> Result<usize, String> {
    let mut steps = 0usize;
    while offset < packet.len() {
        steps += 1;
        if steps > 128 {
            return Err("Malformed DNS response: name pointer loop.".to_string());
        }
        let len = packet[offset];
        if len == 0 {
            return Ok(offset + 1);
        }
        if (len & 0xC0) == 0xC0 {
            if offset + 2 > packet.len() {
                return Err("Malformed DNS response: truncated compression pointer.".to_string());
            }
            return Ok(offset + 2);
        }
        offset += 1 + (len as usize);
    }
    Err("Malformed DNS response: unterminated domain name.".to_string())
}

pub trait DnsResolver: Send + Sync {
    fn resolve_a(&self, hostname: &str, server: &DnsServer) -> Result<Vec<DnsARecord>, String>;
}

#[derive(Debug, Clone)]
pub struct NativeDnsResolver {
    timeout: Duration,
    doh_agent: ureq::Agent,
}

impl Default for NativeDnsResolver {
    fn default() -> Self {
        let timeout = DEFAULT_DNS_TIMEOUT;
        // Reuse a single ureq Agent across lookups to keep TLS root certs and HTTP keep-alive pools warm.
        let config = ureq::Agent::config_builder()
            .timeout_global(Some(timeout))
            .http_status_as_error(false)
            .build();
        Self {
            timeout,
            doh_agent: config.into(),
        }
    }
}

impl NativeDnsResolver {
    fn resolve_doh(&self, hostname: &str, endpoint: &str) -> Result<Vec<DnsARecord>, String> {
        // RFC 8484 Section 4.1 recommends ID=0 for DoH queries to improve HTTP caching.
        let query = encode_a_query(hostname, 0)?;

        let mut response = self
            .doh_agent
            .post(endpoint)
            .header("Content-Type", "application/dns-message")
            .header("Accept", "application/dns-message")
            .send(&query)
            .map_err(|e| format!("DoH request to '{}' failed: {}", endpoint, e))?;

        let status = response.status();
        if !status.is_success() {
            return Err(format!(
                "DoH server '{}' returned HTTP {}.",
                endpoint,
                status.as_u16()
            ));
        }

        let bytes = response
            .body_mut()
            .read_to_vec()
            .map_err(|e| format!("Failed to read DoH response from '{}': {}", endpoint, e))?;

        let (records, _) = decode_a_response(&bytes, None)?;
        Ok(records)
    }

    fn resolve_udp_tcp(&self, hostname: &str, endpoint: &str) -> Result<Vec<DnsARecord>, String> {
        let addr = parse_dns_socket_addr(endpoint)?;
        let tx_id = random_tx_id();
        let query = encode_a_query(hostname, tx_id)?;

        let bind_addr = if addr.is_ipv6() {
            "[::]:0"
        } else {
            "0.0.0.0:0"
        };
        let socket = UdpSocket::bind(bind_addr)
            .map_err(|e| format!("Failed to bind local UDP socket: {}", e))?;
        socket
            .set_read_timeout(Some(self.timeout))
            .map_err(|e| format!("Failed to configure UDP read timeout: {}", e))?;
        socket
            .set_write_timeout(Some(self.timeout))
            .map_err(|e| format!("Failed to configure UDP write timeout: {}", e))?;
        socket
            .connect(addr)
            .map_err(|e| format!("Failed to connect UDP socket to '{}': {}", endpoint, e))?;

        socket
            .send(&query)
            .map_err(|e| format!("Failed to send DNS query to '{}': {}", endpoint, e))?;

        let mut buf = vec![0u8; MAX_UDP_PACKET_SIZE];
        let size = socket
            .recv(&mut buf)
            .map_err(|e| format!("DNS query to '{}' timed out or failed: {}", endpoint, e))?;

        let (records, truncated) = decode_a_response(&buf[..size], Some(tx_id))?;
        if !truncated {
            return Ok(records);
        }

        self.resolve_tcp(addr, &query, tx_id, endpoint)
    }

    fn resolve_tcp(
        &self,
        addr: SocketAddr,
        query: &[u8],
        tx_id: u16,
        endpoint: &str,
    ) -> Result<Vec<DnsARecord>, String> {
        let mut stream = TcpStream::connect_timeout(&addr, self.timeout)
            .map_err(|e| format!("TCP DNS connection to '{}' failed: {}", endpoint, e))?;
        stream
            .set_read_timeout(Some(self.timeout))
            .map_err(|e| format!("Failed to configure TCP read timeout: {}", e))?;
        stream
            .set_write_timeout(Some(self.timeout))
            .map_err(|e| format!("Failed to configure TCP write timeout: {}", e))?;

        let len_prefix = (query.len() as u16).to_be_bytes();
        stream
            .write_all(&len_prefix)
            .and_then(|_| stream.write_all(query))
            .map_err(|e| format!("Failed to send TCP DNS query to '{}': {}", endpoint, e))?;

        let mut resp_len_buf = [0u8; 2];
        stream
            .read_exact(&mut resp_len_buf)
            .map_err(|e| format!("Failed to read TCP DNS response length: {}", e))?;
        let resp_len = u16::from_be_bytes(resp_len_buf) as usize;

        let mut resp_buf = vec![0u8; resp_len];
        stream
            .read_exact(&mut resp_buf)
            .map_err(|e| format!("Failed to read TCP DNS response body: {}", e))?;

        let (records, _) = decode_a_response(&resp_buf, Some(tx_id))?;
        Ok(records)
    }
}

impl DnsResolver for NativeDnsResolver {
    fn resolve_a(&self, hostname: &str, server: &DnsServer) -> Result<Vec<DnsARecord>, String> {
        match server.protocol {
            DnsProtocol::Doh => self.resolve_doh(hostname, &server.endpoint),
            DnsProtocol::UdpTcp => self.resolve_udp_tcp(hostname, &server.endpoint),
        }
    }
}

fn parse_dns_socket_addr(endpoint: &str) -> Result<SocketAddr, String> {
    let trimmed = endpoint.trim();
    if let Ok(addr) = trimmed.parse::<SocketAddr>() {
        return Ok(addr);
    }
    if let Ok(ip) = trimmed.parse::<IpAddr>() {
        return Ok(SocketAddr::new(ip, 53));
    }
    if let Some(inner) = trimmed.strip_prefix('[').and_then(|s| s.strip_suffix(']'))
        && let Ok(v6) = inner.parse::<Ipv6Addr>()
    {
        return Ok(SocketAddr::new(IpAddr::V6(v6), 53));
    }
    let with_port = if trimmed.contains(':') {
        trimmed.to_string()
    } else {
        format!("{}:53", trimmed)
    };
    with_port
        .to_socket_addrs()
        .map_err(|e| format!("Invalid DNS server address '{}': {}", endpoint, e))?
        .next()
        .ok_or_else(|| format!("Could not resolve DNS server address '{}'.", endpoint))
}

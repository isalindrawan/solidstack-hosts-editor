# 09: Custom DNS Server Management & Persistence

**What to build:** Enable users to add, edit, and delete their own custom DNS servers (both custom DoH endpoint URLs and custom UDP/TCP server IP/port addresses), persisted in local AppData settings and immediately selectable everywhere DNS lookups are performed.

**Blocked by:** 08: DNS Lookup (DoH & UDP/TCP Presets), Single Add from URL & Row Re-lookup

**Status:** ready-for-agent

- [ ] Users can open a DNS Server Settings / Manage Custom Servers UI to add a custom DNS server with a display name, protocol (`DoH` or `UDP/TCP`), and endpoint (HTTPS URL for DoH, or IPv4/IPv6 address with optional port defaulting to 53 for UDP/TCP).
- [ ] Invalid custom server inputs (such as non-HTTPS DoH URLs, malformed IP/port syntax, or empty names) are rejected with clear inline validation messages.
- [ ] Users can edit and delete existing custom DNS servers, while built-in presets remain protected from accidental deletion.
- [ ] Custom DNS servers are persisted in local AppData settings across app restarts and appear immediately in the DNS server selector for Single Add from URL, Row Re-lookup, and Bulk Add from URL.
- [ ] If the currently selected custom DNS server is deleted, the selection gracefully falls back to the default DoH preset.
- [ ] Backend service tests verify custom server validation, persistence, and lookup routing through custom DoH and UDP/TCP endpoints via the DNS Resolver seam; frontend `mockIPC` tests verify adding, editing, deleting, validation errors, and selecting custom DNS servers.

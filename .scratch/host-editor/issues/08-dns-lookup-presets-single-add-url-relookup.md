# 08: DNS Lookup (DoH & UDP/TCP Presets), Single Add from URL & Row Re-lookup

**What to build:** Deliver the native DNS resolution engine (supporting IPv4 `A` records via DNS-over-HTTPS by default and standard UDP/TCP port 53 as an option, with built-in Cloudflare, Google, Quad9, and AdGuard presets and persisted last-used server), a Single "Add from URL" workflow with automatic hostname extraction, instant 1-IP upsert, a quick multi-IP picker, lookup metadata display (TTL & DNS server), and a per-row "Re-lookup / Refresh IP" action directly in the Table View.

**Blocked by:** 02: Core Entry Editing (Add, Edit, Delete, Toggle), Upsert Rules & Undo/Redo

**Status:** ready-for-agent

- [ ] The backend implements native IPv4 (`A` record) resolution supporting both DNS-over-HTTPS (RFC 8484 wire format, default) and standard UDP/TCP port 53 (with TCP fallback on truncation and explicit timeouts), exposed behind an injectable DNS Resolver test seam.
- [ ] Built-in DNS server presets are available for Cloudflare, Google, Quad9, and AdGuard (for both DoH and UDP/TCP protocols), and the user's last selected DNS server is persisted in local AppData settings.
- [ ] Input parsing automatically extracts a normalized lowercase hostname from full URLs (with `http://`/`https://`, paths, ports, query strings, or fragments) as well as bare domain names, rejecting malformed inputs with a clear error.
- [ ] In Single "Add from URL", if the lookup returns exactly 1 IPv4 address, the app immediately applies the standard upsert rule (add new, update existing IP, or update and auto-enable disabled) into the draft as an Undo-able action and displays confirmation feedback including TTL and DNS server used.
- [ ] If the lookup returns more than 1 IPv4 address, the app presents a compact IP picker listing all returned IPs (with TTL) and a quick "Use First IP" action so the user selects 1 IP to apply.
- [ ] Lookup failures (NXDOMAIN, no `A` records, timeout, network/resolver error) display a clear, actionable error message without modifying the draft.
- [ ] Entries resolved via DNS display their lookup metadata (TTL and DNS server used) in the Table View, and every existing row provides a "Re-lookup / Refresh IP" button that re-queries that row's hostname using the selected DNS server (following the same 1-IP immediate update / >1-IP picker flow).
- [ ] Backend service tests verify URL hostname extraction, DoH/UDP-TCP dispatch, single-IP, multi-IP, error handling, and selected-server persistence via the injected DNS Resolver seam; frontend `mockIPC` tests verify Single Add from URL (1-IP auto-apply, multi-IP picker, failure feedback), metadata display, and row Re-lookup.

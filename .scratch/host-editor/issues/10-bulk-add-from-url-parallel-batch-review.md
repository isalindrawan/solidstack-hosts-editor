# 10: Bulk Add from URL with Parallel Lookup & Batch Review

**What to build:** Add a Bulk Add from URL mode where users can paste multiple URLs or domains (one per line), resolve all unique hostnames in parallel against the chosen DNS server, review the batch results (with automatic readiness for single-IP results, pre-selected first IP + inline dropdown for multi-IP results, and per-row Retry/Skip for failures), and apply all ready entries into the draft in a single Undo-able step.

**Blocked by:** 08: DNS Lookup (DoH & UDP/TCP Presets), Single Add from URL & Row Re-lookup

**Status:** ready-for-agent

- [ ] The Add from URL flow provides a Bulk mode accepting multi-line input (one URL or domain per line), ignoring blank lines, extracting normalized hostnames, and deduplicating repeated hostnames within the batch while preserving order.
- [ ] The backend resolves the batch concurrently with bounded parallelism against the chosen DNS server (preset or custom) and returns per-hostname results (resolved IPs with TTL or error reason).
- [ ] The batch review UI clearly displays each hostname's lookup outcome:
  - Single-IP domains are automatically marked ready with their resolved IP and TTL.
  - Multi-IP domains default to the first returned IP and provide an inline dropdown to switch to any other returned IP.
  - Failed lookups are highlighted with their error reason and offer per-row **Retry** (re-running just that hostname) and **Skip** controls.
- [ ] Clicking **Apply All** upserts all ready/selected non-skipped entries into the editor draft (following standard add/update/auto-enable rules) as a single Undo/Redo transaction, attaches lookup metadata, and displays a concise summary of added versus updated entries.
- [ ] Backend service tests verify bulk extraction, batch deduplication, bounded parallel resolution, and partial failure handling via the DNS Resolver seam; frontend `mockIPC` tests verify multi-line input, multi-IP dropdown selection, per-row Retry and Skip, single-transaction Apply All, and Undo/Redo.

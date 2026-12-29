# 02: Core Entry Editing (Add, Edit, Delete, Toggle), Upsert Rules & Undo/Redo

**What to build:** Let users add entries manually, edit existing entries, delete rows, and toggle entries between enabled and disabled (commented/uncommented) inside an in-memory editor draft—enforcing case-insensitive hostname upsert semantics (updating existing entries and auto-enabling disabled ones instead of duplicating), tracking unsaved-changes state, and providing full Undo/Redo history across all draft modifications.

**Blocked by:** 01: Tracer Bullet — Elevated Startup, Hosts Parsing, Table View & Theme

**Status:** ready-for-agent

- [ ] Users can open an Add Manual flow to enter an IP address, hostname, and optional inline comment and add it to the draft.
- [ ] Adding a hostname that does not yet exist (matched case-insensitively) appends a new active entry to the draft.
- [ ] Adding a hostname that already exists and is active updates its IP (and comment if provided) in place rather than creating a duplicate row.
- [ ] Adding a hostname that already exists and is disabled updates its IP (and comment if provided) and automatically enables (uncomments) the entry.
- [ ] If multiple pre-existing rows share the hostname being added, the upsert updates the surviving target (preferring the last active match, otherwise the last disabled match), ensures it is enabled, and removes the stale duplicate matches for that hostname.
- [ ] Users can edit an existing entry's IP address, hostname, or inline comment in the Table View.
- [ ] Users can toggle any entry between Enabled and Disabled with a single click and delete any entry from the draft.
- [ ] Any modification that makes the draft differ from the last loaded/saved state displays a visible unsaved-changes indicator; reverting back to the saved state clears the indicator.
- [ ] Full Undo and Redo (toolbar controls and standard keyboard shortcuts) reverse and replay every draft edit cleanly (add, edit, delete, toggle, and upsert).
- [ ] Backend service tests verify all upsert edge cases (new, update active, update and auto-enable disabled, case-insensitive matching, multi-match consolidation), and frontend `mockIPC` tests verify all CRUD, dirty-state, and Undo/Redo interactions.

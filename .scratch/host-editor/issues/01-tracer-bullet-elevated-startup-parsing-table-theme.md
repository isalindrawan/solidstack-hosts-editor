# 01: Tracer Bullet — Elevated Startup, Hosts Parsing, Table View & Theme

**What to build:** Launch the Windows desktop app with Administrator elevation requested automatically on startup via its Windows UAC manifest, automatically load and parse the Windows system hosts file into a structured document model, display all parsed host entries in a clean English Table View with Dark/Light theming (following the Windows system theme by default with a persisted manual toggle), and establish both automated test harnesses (Rust service layer with real temporary directories and React UI over Tauri IPC mocks).

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] Windows builds embed a UAC application manifest requesting `requireAdministrator` execution level so the app prompts for Administrator elevation on launch.
- [ ] On startup, the app automatically loads the Windows system hosts file and displays the active file path and parsed host entries in the Table View.
- [ ] Hosts file parsing preserves document structure (blank lines, prose/header comments, entry ordering, and inline comments) in the underlying document model.
- [ ] Commented lines are classified as disabled host entries if and only if stripping the leading `#` and whitespace yields a valid IPv4/IPv6 token followed by at least one valid hostname token; ordinary prose comments (such as the default Windows copyright header) are preserved as non-entry comments and not shown as toggleable host rows.
- [ ] Multi-hostname lines (active or disabled, such as a single IP mapped to multiple space-separated hostnames with an optional inline comment) expand into separate consecutive per-domain rows in the Table View while retaining each row's IP, enabled state, and inline comment.
- [ ] Each row in the Table View displays its enabled/disabled status, IP address, hostname, and inline comment.
- [ ] The UI is in English and supports Dark and Light themes, defaulting to the Windows system preference with a manual theme switch persisted in the app's local AppData settings JSON file.
- [ ] Backend automated tests run through the high-level Rust application service seam using temporary directories to verify loading, parsing, disabled-vs-prose comment disambiguation, multi-hostname splitting, and settings persistence.
- [ ] Frontend automated tests run through the top-level React application over Tauri IPC mocks (`mockIPC`) to verify startup auto-load rendering, empty/error load states, and Dark/Light theme switching.

# 04: Auto-Backup Rotation, Restore Dialog & Windows DNS Cache Flush

**What to build:** Protect every Save against mistakes by automatically creating a timestamped backup in the app's local AppData backup directory (retaining up to 20 most recent backups) with an in-app Restore Backup dialog, and automatically flush the Windows DNS cache (`ipconfig /flushdns`) after saving to the system hosts file with a persisted on/off toggle and a manual Flush DNS button.

**Blocked by:** 03: Safe File Persistence — Save, Open, Save As, Validation & Unsaved-Changes Guard

**Status:** ready-for-agent

- [ ] Before overwriting an existing target file on Save, the backend copies the current on-disk file into the app's local AppData backups directory with a sortable timestamped filename and metadata (original source path, timestamp, file size), leaving the Windows system hosts directory uncluttered.
- [ ] Backup rotation retains at most the 20 newest backups and automatically prunes older backups beyond the limit.
- [ ] Users can open a Restore Backup dialog listing available timestamped backups (newest first), inspect/preview a backup, and restore it cleanly.
- [ ] After saving to the Windows system hosts file, the backend runs `ipconfig /flushdns` silently (no visible console flash) when the auto-flush toggle is enabled, and reports success or failure status to the UI.
- [ ] Saving to a non-system file (such as via Save As to a custom path) does not trigger automatic DNS flushing.
- [ ] Users have a manual "Flush DNS" button and an "Auto-flush DNS on Save" toggle (default on) whose state is persisted in local AppData settings.
- [ ] Backend service tests verify backup creation, 20-backup pruning, restore behavior (using real temporary directories), and DNS flush invocation/toggle/error handling via the injected DNS Flusher seam; frontend `mockIPC` tests verify the Restore Backup dialog, auto-flush toggle persistence, and manual Flush DNS feedback.

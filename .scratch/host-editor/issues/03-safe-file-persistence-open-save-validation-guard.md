# 03: Safe File Persistence — Save, Open, Save As, Validation & Unsaved-Changes Guard

**What to build:** Enable saving the current draft back to disk with round-trip preservation of comments, blank lines, inline comments, and Windows CRLF line endings; opening arbitrary hosts files and saving to new paths via Open and Save As; blocking Save with clear per-entry errors when IP or hostname syntax is invalid; and guarding against accidental data loss when closing the app or opening another file with unsaved changes.

**Blocked by:** 02: Core Entry Editing (Add, Edit, Delete, Toggle), Upsert Rules & Undo/Redo

**Status:** ready-for-agent

- [ ] Saving serializes the document in original order, preserving blank lines, non-entry prose comments verbatim, inline comments, and Windows CRLF line endings, formatting active entries as IP + tab + hostname (+ optional inline comment) and disabled entries with a leading `# `.
- [ ] Pre-save validation checks every entry (active and disabled) for valid IPv4/IPv6 syntax and valid hostname syntax; if any entry is invalid, Save is blocked and clear per-entry validation errors are displayed in the UI.
- [ ] Successful Save writes safely to disk (atomic-style write with safe fallback for restricted Windows system directories), updates the saved baseline, and clears the unsaved-changes indicator.
- [ ] Users can open any hosts-formatted file via an Open file dialog, updating the active file path and loading its parsed entries into the editor.
- [ ] Users can save the current draft to a new path via a Save As dialog, updating the active file path upon completion.
- [ ] Attempting to close the application window or open a different file while unsaved changes exist prompts a confirmation dialog offering Save, Discard, or Cancel.
- [ ] Backend service tests using real temporary files verify round-trip fidelity (comments, blank lines, inline comments, CRLF), pre-save validation failures, Open, Save, and Save As; frontend `mockIPC` tests verify validation error display, Open/Save/Save As flows, and the unsaved-changes confirmation guard.

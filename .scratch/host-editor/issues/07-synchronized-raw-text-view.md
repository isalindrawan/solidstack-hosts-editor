# 07: Synchronized Raw Text View

**What to build:** Allow users to switch seamlessly between the structured Table View and a Raw Text View showing the exact serialized hosts file content, supporting direct raw text editing with syntax error feedback and full two-way synchronization into the draft and Undo/Redo history.

**Blocked by:** 02: Core Entry Editing (Add, Edit, Delete, Toggle), Upsert Rules & Undo/Redo

**Status:** ready-for-agent

- [ ] A prominent view toggle lets users switch between Table View and Raw Text View at any time.
- [ ] Switching from Table View to Raw Text View displays the exact serialized text representation of the current draft (preserving comments, blank lines, inline comments, and enabled/disabled prefixes).
- [ ] Editing in Raw Text View updates the draft's unsaved-changes state and synchronizes back into structured entries when switching to Table View or saving, recording the edit as a reversible Undo/Redo step.
- [ ] If the user introduces malformed syntax on an active host line in Raw Text View, clear line-level syntax error feedback is shown before allowing sync/save of invalid lines.
- [ ] Backend service tests verify raw-text parse/serialize round-trips and malformed-line error reporting; frontend `mockIPC` tests verify Table ↔ Raw Text switching, raw editing reflecting in Table View, syntax error surfacing, and Undo/Redo across view switches.

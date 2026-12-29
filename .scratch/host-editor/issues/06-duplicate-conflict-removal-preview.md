# 06: Duplicate & Conflict Removal with Preview Dialog

**What to build:** Provide a one-click Duplicate Removal tool that analyzes exact duplicates and hostname conflicts across the current draft—prioritizing active entries over disabled entries and keeping the last (bottom-most) entry—displays a clear Preview Dialog showing what will be kept versus removed or consolidated, and applies the cleanup in one Undo-able step upon confirmation.

**Blocked by:** 02: Core Entry Editing (Add, Edit, Delete, Toggle), Upsert Rules & Undo/Redo

**Status:** ready-for-agent

- [ ] Duplicate analysis groups entries by case-insensitive hostname while leaving blank lines and non-entry prose comments untouched.
- [ ] Exact duplicates (same IP and same hostname) are flagged for removal, keeping only the surviving copy.
- [ ] Hostname conflicts (same hostname with different IPs) are consolidated by keeping the last (bottom-most) entry and marking earlier entries as superseded.
- [ ] Active entries take priority over disabled entries: if a hostname has both active and disabled entries, the last active entry survives and all disabled and earlier active copies are removed; if all entries for a hostname are disabled, the last disabled entry survives.
- [ ] Triggering "Remove Duplicates" opens a Preview Dialog detailing each affected hostname group, showing the surviving entry alongside every entry slated for removal (labeled as exact duplicate, superseded IP conflict, or disabled shadow) and total removal counts.
- [ ] When no duplicates or conflicts exist, the UI informs the user clearly instead of showing an empty confirmation list.
- [ ] Confirming in the Preview Dialog applies all removals to the draft in a single Undo/Redo transaction and marks the draft as having unsaved changes.
- [ ] Backend service tests verify all deduplication and priority permutations (exact duplicates, different-IP last-wins, active-over-disabled priority, disabled-only last-wins, comment/blank-line preservation), and frontend `mockIPC` tests verify the Preview Dialog, empty-state message, apply confirmation, and Undo/Redo.

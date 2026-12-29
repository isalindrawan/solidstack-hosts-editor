# 05: Search, Quick Filters & Multi-Select Bulk Actions

**What to build:** Give users fast navigation and batch editing in the Table View with real-time search across IPs, hostnames, and comments, live-counted quick filter chips (All, Active, Disabled, and Duplicates & Conflicts), and multi-select row checkboxes for bulk Enable, Disable, or Delete in a single Undo-able step.

**Blocked by:** 02: Core Entry Editing (Add, Edit, Delete, Toggle), Upsert Rules & Undo/Redo

**Status:** ready-for-agent

- [ ] A real-time search input filters visible Table View rows case-insensitively across IP address, hostname, and inline comment.
- [ ] Quick filter chips for `All`, `Active`, `Disabled`, and `Duplicates & Conflicts` display live counts computed from the current draft and filter the table accordingly (combining cleanly with the active search query).
- [ ] Entries sharing a case-insensitive hostname with at least one other entry in the draft are visually badged/identified so duplicates and conflicts are easy to spot.
- [ ] Each table row has a selection checkbox, plus a header checkbox to select or deselect all currently visible (filtered) rows.
- [ ] When one or more rows are selected, a bulk action bar appears offering bulk **Enable**, bulk **Disable**, and bulk **Delete** for all selected rows.
- [ ] Executing a bulk action applies to all selected entries as a single Undo/Redo transaction and clears or updates the selection appropriately.
- [ ] Frontend `mockIPC` tests verify real-time search, filter chip counts and filtering (including `Duplicates & Conflicts`), select-all on filtered results, bulk Enable/Disable/Delete, and single-step Undo/Redo of bulk actions.

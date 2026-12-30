# Table Sorting & About Dialog — Short Design Spec

Date: 2026-12-30
Size: Small change

## Intent & Why
Make large hosts tables faster to scan by allowing view-only column sorting without altering the underlying file order, and give the application clear branding and developer attribution via an **About** dialog accessible from the Menubar.

## Goals, Non-Goals, Anti-Goals
- **Goals**:
  - View-only column sorting on `Status`, `IP Address`, `Hostname`, and `Comment` in `HostsTable` with 3-click cycle: `asc` → `desc` → `none` (original file order).
  - Numeric IPv4 octet sorting (`10.0.0.2` < `10.0.0.10`), canonical IPv6 ordering after IPv4, case-insensitive `Hostname`/`Comment` sorting (empty comments placed at the bottom in both directions), and `Active` before `Disabled` on `asc`.
  - Reset pagination to page 1 when sort changes; keep `history.present` and `isDirty` completely untouched.
  - Add an **About** button directly to the right of `View` in `AppMenubar` that opens a shadcn/ui `AboutDialog` displaying:
    - App name: **SolidStack Host Editor** (also update the Menubar title to **SolidStack Host Editor**)
    - Version: read dynamically from `package.json` (`0.1.0`)
    - Developer: **Faisal Indrawan**
    - GitHub: `https://github.com/isalindrawan` (opens via `@tauri-apps/plugin-opener` `openUrl`, with standard anchor fallback)
    - License: **Open Source (MIT)**
- **Non-Goals**: Drag-and-drop row reordering or persisting sorted order into the on-disk `hosts` file.
- **Anti-Goals**: Sorting must never mark the document dirty or mutate `HostsDocument.nodes`.

## Constraints
- Zero new npm or Cargo dependencies (`lucide-react`, shadcn `Dialog`/`Button`/`Badge`, and `@tauri-apps/plugin-opener` are already installed).
- Preserve all existing Vitest (66) and Cargo (43) tests plus TypeScript strict mode (`tsc && vite build`).

## Approaches
- **Approach A — Pure `sortEntries` helper in `src/entryFilters.ts` + `AboutDialog` component (Selected)**: Lightweight, zero new dependencies, directly unit-testable, fits the existing modular UI architecture.
- **Approach B — `@tanstack/react-table`**: Overkill for 4 columns and requires rewriting `HostsTable` and its tests.

## What Is Left to the Builder
- Exact Lucide icons (`ArrowUpDown`, `ArrowUp`, `ArrowDown`, `Info`, `ExternalLink`) and accessible `aria-sort` attributes on sortable `<TableHead>` cells.
- Test coverage in `src/entryFilters.test.ts`, `src/components/AppHeader.test.tsx`, and `src/App.test.tsx`.

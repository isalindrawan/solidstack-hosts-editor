# About Dialog Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign `AboutDialog` into a minimalist, centered native-style desktop About dialog featuring the app icon, name, version badge, accurate feature summary, and a balanced metadata card.

**Architecture:** Copy the pre-generated 256×256 PNG icon from `src-tauri/icons/128x128@2x.png` to `src/assets/appIcon.png` and import it statically in `AboutDialog.tsx` so Vite bundles a lightweight HiDPI-ready image (~65 KB) compliant with the strict `img-src 'self' data:` CSP. Restructure `AboutDialog.tsx` into a centered hero header (`DialogHeader`) plus a compact bordered metadata card (`dl` with dividers) and `Close` footer, verified by a dedicated Vitest + Testing Library unit test.

**Tech Stack:** React 19, TypeScript, Tailwind CSS v4, Radix/Shadcn UI (`Dialog`, `Badge`, `Button`), `lucide-react`, `@tauri-apps/plugin-opener`, Vitest, Testing Library.

**Spec:** `docs/superpowers/specs/2026-12-30-about-dialog-redesign-design.md`

## Global Constraints

- Use existing stack only (no new dependencies).
- Strict WebView CSP (`img-src 'self' data:`): use local bundled asset `src/assets/appIcon.png`, never the 6.4 MB `public/icon.png`.
- Preserve `AboutDialogProps` (`{ onClose: () => void }`) unchanged.
- Preserve GitHub external link behavior (`openUrl` with `window.open(..., "_blank", "noopener,noreferrer")` fallback).
- Copy stays in English, matching the rest of the application.
- Add a concise comment above any newly created named function explaining its purpose and mechanism (per `AGENTS.md`).

## Review Focus

- `openUrl` rejection fallback: when Tauri's `openUrl` throws (e.g. in browser/test environment), clicking the GitHub button falls back to `window.open` with `noopener,noreferrer` instead of unhandled rejection.
- Accessible dialog semantics: `DialogTitle` and `DialogDescription` remain present and readable by screen readers, and the app icon has an accurate `alt` attribute (`"SolidStack Hosts Editor icon"`).
- Close callback on button click and dialog dismiss: clicking `Close` invokes `onClose` exactly once.

---

### Task 1: Add Lightweight App Icon Asset & Redesign `AboutDialog`

**Files:**
- Create: `src/assets/appIcon.png` (copied from `src-tauri/icons/128x128@2x.png`)
- Create: `src/components/dialogs/AboutDialog.test.tsx`
- Modify: `src/components/dialogs/AboutDialog.tsx`

**Interfaces:**
- Consumes: `src/assets/appIcon.png` (Vite static PNG import), `package.json` (`version`), `@tauri-apps/plugin-opener` (`openUrl`), `@/components/ui/dialog`, `@/components/ui/badge`, `@/components/ui/button`.
- Produces: `export interface AboutDialogProps { onClose: () => void }` and `export function AboutDialog({ onClose }: AboutDialogProps)` in `src/components/dialogs/AboutDialog.tsx`.

- [ ] **Step 1: Copy lightweight 256×256 icon asset into `src/assets/appIcon.png`**

Run:
```powershell
New-Item -ItemType Directory -Path src/assets -Force | Out-Null
Copy-Item -Path src-tauri/icons/128x128@2x.png -Destination src/assets/appIcon.png -Force
```
Expected: `src/assets/appIcon.png` exists (~65 KB, 256×256 PNG).

- [ ] **Step 2: Write the failing test in `src/components/dialogs/AboutDialog.test.tsx`**

Mock `@tauri-apps/plugin-opener` (`openUrl`) and cover:
1. Renders the centered app icon (`alt="SolidStack Hosts Editor icon"`), app title `"SolidStack Hosts Editor"`, version badge `v${pkg.version}`, and the spec's short description mentioning DNS-over-HTTPS, duplicate/conflict cleanup, automatic backups, and DNS flushing.
2. Renders metadata labels and values: `Developer` (`Faisal Indrawan`), `GitHub` (`github.com/isalindrawan`), and `License` (`Open Source (MIT)`).
3. Clicking the GitHub button calls `openUrl("https://github.com/isalindrawan")`.
4. When `openUrl` rejects, clicking the GitHub button falls back to `window.open("https://github.com/isalindrawan", "_blank", "noopener,noreferrer")`.
5. Clicking the `Close` button calls `onClose` once.

- [ ] **Step 3: Run the test to verify it fails against the old `AboutDialog`**

Run: `pnpm test src/components/dialogs/AboutDialog.test.tsx` (or `.\node_modules\.bin\vitest.cmd run src/components/dialogs/AboutDialog.test.tsx`)
Expected: FAIL because the old `AboutDialog` does not render the app icon `<img>` or the new description.

- [ ] **Step 4: Update `AboutDialog` in `src/components/dialogs/AboutDialog.tsx`**

Keep `export interface AboutDialogProps { onClose: () => void }` and `export function AboutDialog({ onClose }: AboutDialogProps)`:
- Import `appIcon` from `@/assets/appIcon.png`.
- Remove unused `Info` icon and `Separator` import.
- Use `DialogContent className="max-w-sm"`.
- Centered hero `DialogHeader` (`items-center text-center space-y-2`):
  - `<img src={appIcon} alt="SolidStack Hosts Editor icon" className="h-16 w-16 rounded-2xl shadow-sm" width={64} height={64} />`
  - `<DialogTitle className="text-lg">SolidStack Hosts Editor</DialogTitle>`
  - `<Badge variant="secondary" className="font-mono">v{pkg.version}</Badge>`
  - `<DialogDescription className="text-center text-xs leading-relaxed">Manage your Windows hosts file with built-in DNS-over-HTTPS lookup, duplicate and conflict cleanup, automatic backups, and one-click DNS flushing.</DialogDescription>`
- Compact metadata card (`<dl className="divide-y divide-border/60 rounded-lg border bg-muted/30 text-xs">`) with 3 balanced rows (`px-3.5 py-2.5 flex items-center justify-between gap-4`):
  - `Developer` → `Faisal Indrawan`
  - `GitHub` → interactive `<button type="button" onClick={() => void handleOpenGithub()}>` showing `github.com/isalindrawan` + `ExternalLink` icon
  - `License` → `Open Source (MIT)`
- `DialogFooter` with `Close` button calling `onClose`.

- [ ] **Step 5: Run tests to verify everything passes**

Run: `pnpm test src/components/dialogs/AboutDialog.test.tsx`
Expected: PASS (all assertions green).

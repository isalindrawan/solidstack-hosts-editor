# About Dialog Redesign — Short Design

## Intent & Why

Redesign the About dialog (`src/components/dialogs/AboutDialog.tsx`) so it feels like a polished, minimalist native desktop About dialog with clear app identity and accurate, scannable metadata.

## Goals, Non-Goals & Anti-Goals

- **Goals:**
  - Display the app icon centered at the top (sharp on HiDPI displays, lightweight asset).
  - Show the app name (`SolidStack Hosts Editor`), version badge (`v{pkg.version}`), and a concise, accurate description of the app's core capabilities (Windows `hosts` management, built-in DoH lookup, duplicate/conflict cleanup, automatic backups, and DNS cache flushing).
  - Keep Developer (`Faisal Indrawan`), GitHub link (`github.com/isalindrawan` via `openUrl` with `window.open` fallback), and License (`Open Source (MIT)`) in a clean, balanced metadata card.
  - Preserve full keyboard/screen-reader accessibility (`DialogTitle`, `DialogDescription`, accessible button/link labels) and light/dark theme support.
- **Non-Goals:** Adding extra feature lists, changelog tabs, or update checkers.
- **Anti-Goals:** Loading the 6.4 MB source `public/icon.png` directly in the dialog; cluttering the layout with unnecessary badges or borders.

## Constraints

- Existing stack only: React 19, Tailwind CSS v4, Shadcn UI (`Dialog`, `Badge`, `Button`), `lucide-react`, `@tauri-apps/plugin-opener`.
- Strict WebView CSP (`img-src 'self' data:`) — local bundled asset or `public/` path only.
- Existing `AboutDialogProps` (`{ onClose: () => void }`) stays unchanged.

## Approaches

- **Option A (Selected) — Centered Hero + Compact Metadata Card:** Centered icon (`64x64` / `h-16 w-16`), app title, version badge, and short centered description on top; a single subtle bordered container (`rounded-lg border bg-muted/30 divide-y`) holding the 3 metadata rows (Developer, GitHub, License) below; `Close` button in the footer. Chosen for clear visual hierarchy and balanced 3-row symmetry.
- **Option B (Rejected) — Centered Hero + Borderless 2-Column Metadata Grid:** Lighter chrome, but the 3 metadata items create an unbalanced orphan row.

## Key Decisions

- **Icon asset (assistant call):** Copy `src-tauri/icons/128x128@2x.png` (256×256, ~65 KB) to `src/assets/appIcon.png` and import it statically in `AboutDialog.tsx` so it renders sharply at `64×64` (`h-16 w-16`) on HiDPI screens without shipping or loading the 6.4 MB source image.
- **Copy (assistant call):** English, matching the rest of the app:
  > "Manage your Windows hosts file with built-in DNS-over-HTTPS lookup, duplicate and conflict cleanup, automatic backups, and one-click DNS flushing."
- **Layout structure:**
  - `DialogContent` (`max-w-sm` or `max-w-md` — `max-w-sm` keeps the centered hero compact and native-feeling).
  - Centered `DialogHeader` (`items-center text-center`): `64×64` app icon (`rounded-2xl shadow-sm`), `DialogTitle` (`SolidStack Hosts Editor`), `Badge` (`v{pkg.version}`), and `DialogDescription` (short description).
  - Metadata card (`rounded-lg border bg-muted/30 divide-y divide-border/60`): `Developer`, `GitHub` (interactive external link button), `License`.
  - `DialogFooter`: `Close` button.
- **Testing:** Add a focused unit test in `src/components/dialogs/AboutDialog.test.tsx` verifying icon rendering, title/version/description, metadata fields, GitHub link action, and Close callback.

## Left to the Builder

- Exact Tailwind spacing/typography fine-tuning for balanced light/dark appearance.
- Checking `tsconfig.json` / `src/vite-env.d.ts` (or `assets.d.ts`) if TypeScript needs a `.png` module declaration for static image imports.

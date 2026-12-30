# AGENTS.md — React Project Guidelines

## Purpose

This document defines the implementation rules for this React project. Follow the existing project conventions first; use these guidelines whenever the repository does not define a more specific rule.

## Core Principles

- Use TypeScript for all new application code. Avoid `any`; prefer explicit types, `unknown`, and type guards.
- Keep pages thin: a page composes UI, coordinates view state, and calls feature hooks. Put reusable UI, business logic, and data access outside the page.
- Prefer small, cohesive modules over large files with unrelated responsibilities.
- Do not introduce a dependency when the existing stack, a platform API, or a small local utility already solves the problem well.
- Make the smallest safe change that fulfills the request. Preserve existing public behavior unless the task explicitly changes it.
- Never commit secrets, tokens, certificates, API keys, `.env` files, or generated build artifacts.

## Required Global Skills

The following globally installed skills are mandatory. Before starting work in their scope, read the relevant skill instructions in full and apply them throughout the implementation. If a required skill is not exposed in the current session, state that it is unavailable rather than inventing its instructions.

### `ponytail`

- Use the `ponytail` skill for every task that falls within its documented scope.
- Read its instructions before taking related implementation actions, and follow its required workflow and validation steps.

### `vercel-react-best-practices`

- Use the `vercel-react-best-practices` skill for all React implementation work, including pages, hooks, state management, desktop/web platform behavior, performance, and data fetching.
- Consult it before making architecture decisions or changing React code that can affect behavior, performance, or platform compatibility.

## Tooling and Commands

- Use **pnpm** for dependency management and scripts. Do not use `npm install`, `npm run`, or commit `package-lock.json`.
- Before adding a package, verify that it is maintained, compatible with the installed React, Vite, and Tauri versions, and needed by the project.
- After changing dependencies, update `pnpm-lock.yaml` and run the relevant checks.
- After completing each user prompt, run the project's configured formatter (e.g. Prettier via `pnpm`) on every modified file if a formatter is configured.
- Use the project's configured formatter, linter, type checker, and test commands before handing off work.

## Naming and File Conventions

- Use **camelCase** for all project file and directory names: `createProduct.tsx`, `useAuthSession.ts`, `formCreate.tsx`.
- Keep framework-required and tool-required filenames unchanged, such as `package.json`, `tsconfig.json`, `.env`, native platform files, and files explicitly required by an external library.
- Use **PascalCase** for React component names and TypeScript types: `CreateProduct`, `ProductFormValues`.
- Use **camelCase** for variables, functions, hooks' local helpers, and object properties.
- Name hooks with the `use` prefix and custom components with a clear domain or UI purpose.
- Prefer named exports unless the project convention requires default exports.
- Add a concise comment above every newly created function explaining its purpose and the main mechanism it uses. Document named functions and non-trivial handlers; keep simple inline render callbacks covered by their surrounding function's comment.
- Do not create or use barrel exports (`index.ts` files that re-export sibling modules). Import each module directly from its source file.
- Keep one primary component, hook, or responsibility per file when practical.
- Put every custom component in its own file. Do not declare reusable or local UI components
  inline in a page file.
- Pages live directly under `src/pages/<feature>/`: use `index.tsx` for the primary
  page, `details.tsx` for a detail view, and `create.tsx`/`edit.tsx` for forms.
- Put feature-local components and schemas in `src/pages/<feature>/partial/`.
- For TypeScript type placement rules, follow the **TypeScript Type Placement** section below. Do not use ambiguous global filenames such as `types.ts`, `common.ts`, or `models.ts`.

## TypeScript Type Placement

Declare types and interfaces as close as possible to their use. Move a type to a broader scope only when it is shared at that scope; keep form schemas and their inferred types beside the form when practical.

| Scope               | When to use                                                                                                 | Location                                                                                   |
| ------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Local               | Used in one file, such as component props or a local function parameter                                     | At the top of that component, screen, service, or other source file, before implementation |
| Feature or module   | Shared by multiple files within the same feature or module, such as its API payloads, responses, or state   | Near those files, for example `features/<feature>/types.ts` or `<feature>.types.ts`        |
| Global or shared    | Core application entities or utility types used across multiple features                                    | `src/types/<domain>.ts`                                                                    |
| Ambient declaration | Global declarations, third-party module augmentation or missing module types, and static asset declarations | A `*.d.ts` file; never use it for ordinary application data models                         |

Example placement (illustrative, not a list of existing files):

```txt
src/
  components/appButton.tsx       # AppButtonProps used in this file
  screens/attendance/
    index.tsx                    # screen-local types
    attendance.types.ts          # types shared within attendance
  types/employee.ts              # entity shared across features
  assets.d.ts                    # static asset declarations
```

## Project Structure

Keep the following responsibilities clear. Do not create new top-level folders without a concrete reason.

```txt
src/
  components/             # App-wide reusable components
  components/ui/          # Reusable Shadcn UI primitives/wrappers
  constants/              # Static configuration, enums, route keys, static values
  contexts/               # React contexts and their providers
  helpers/                # Helpers grouped by their originating page or service
  hooks/                  # Reusable custom React hooks
  libs/                   # Third-party library setup and adapters (Tauri, CodeMirror, etc.)
  pages/                  # Page-level composition
    <feature>/
      partial/            # Components/forms used only by that feature or page
  services/               # Side-effect & transport services (Tauri IPC, API, system services)
  styles/                 # Global styling configuration, tokens, and shared style helpers
  types/                  # Shared named TypeScript types and interfaces grouped by domain/origin
  utils/                  # Framework-agnostic utilities reusable across features
```

### Placement Rules

- Put a component in `components/` only when it is reusable across multiple features.
- Put shared UI primitives and wrappers in `components/ui/`. Prefer these over direct raw library components in pages.
- Put feature-exclusive components in `pages/<feature>/partial/`; do not export them as app-wide components prematurely.
- Put forms in the same page feature's `partial/` folder. For example:

```txt
pages/products/createProduct.tsx
pages/products/partial/formCreate.tsx
pages/products/partial/productFormSchema.ts
```

- Put generic pure helpers in `utils/`; put helpers tied to a specific workflow, page, or service in `helpers/` or that feature's folder.
- Group helpers by their origin using the source module name, for example `helpers/hostsService.ts` for parsing, mapping, and display-support functions extracted from `services/hostsService.ts`.
- Keep `services/` focused on API/IPC calls and transport concerns. Move validation, parsing, mapping, formatting, session coordination, and other non-request logic to the corresponding helper so services stay small.
- `libs/` owns library configuration and adapters, not feature business rules.
- Keep API clients and transport concerns separate from presentation components.

## UI and Styling

- Use **Tailwind CSS** for all new component and page styling.
- Align numeric inputs to the right. Align currency or nominal values displayed in text or table cells to the right, using a full-width or right-aligned layout so the alignment is visible.
- Reuse existing design tokens, spacing, typography, colors, and UI wrappers before creating new styles.
- Use `Shadcn UI` as the base for UI controls. When an app-specific component is needed, compose or wrap a `Shadcn UI` component instead of rebuilding base behavior from scratch.
- Build a shared component when the same UI pattern appears in two or more pages, such as inputs, buttons, date pickers, empty states, or confirmation dialogs if needed.
- Keep local styling close to the component. Use `styles/` only for truly global styling, theme configuration, or shared styling helpers.
- Avoid hard-coded colors and magic spacing values when a semantic token or Tailwind utility exists.
- Ensure layouts work on small and large viewports/windows, keyboard navigation, and both light and dark themes.

### Component API Requirements

- Components should be configurable through typed props when reasonable: `variant`, `size`, `loading`, `disabled`, `readOnly`, `error`, and accessibility props.
- All interactive form controls must support `disabled`. Controls that display or accept editable values should support `readOnly` when the underlying HTML/UI control permits it.
- While a form submission is pending, disable duplicate actions and prevent repeated submits. Keep values visible unless clearing is an intentional success behavior.
- Buttons must expose loading feedback and must not silently ignore clicks.
- Do not create an overly generic component API for a one-off page. Extract only the variation that is genuinely needed.

### Network Submission Behavior

- Every network-backed or IPC-backed submit action must keep explicit pending state, prevent duplicate requests, and show a visible loading indicator and loading label on its submit button.
- While pending, disable the submit button and all relevant editable or interactive controls, including navigation or dialog close actions that could interrupt the operation when appropriate.
- Use an `AbortController` (or request sequence guard for non-abortable IPC calls) for a submit that can unmount or be replaced; abort or ignore stale results during cleanup or replacement.
- Services must return the backend message or a contextual fallback. The page must show one clear success or failure notice/toast with that message, and navigate/close only after a confirmed success response.

## Dates, Numbers, and Localization

- Display dates consistently as `DD MMM YYYY` unless a product requirement specifies another format.
- Format dates, times, numbers, and currencies through shared utilities with an explicit locale and time zone where needed. Do not scatter `toLocaleString()` configuration across pages.
- Store and exchange timestamps in an unambiguous format (normally ISO 8601 / UTC); convert only at the presentation boundary.
- Never parse non-ISO dates by relying on the JavaScript `Date` constructor alone.

## React and State Management

- Use React hooks correctly and obey the Rules of Hooks: call hooks only at the top level of React components or custom hooks.
- Use `useState` for local UI state, `useRef` for mutable values that do not render, `useMemo` for expensive derived values, and `useCallback` only when referential stability is needed.
- Do not use `useMemo` or `useCallback` by default; use them when they prevent measurable unnecessary work or are required by memoized children/dependencies.
- Derive values during rendering when possible instead of storing duplicated derived state.
- Keep global state minimal. Store only data that is genuinely shared across distant parts of the app; keep feature and form state local.
- Select narrowly from global stores to avoid unnecessary re-renders. Do not subscribe a component to an entire store when it needs a few fields.
- Never perform side effects during render. Use effects for synchronization with external systems and clean up subscriptions, timers, listeners, and requests.

## Performance and Reliability

- Provide stable keys and avoid inline item renderers that cause avoidable list work when the list is performance-sensitive.
- Paginate or virtualize large datasets.
- Optimize images: use appropriate dimensions, placeholders, caching where available, and avoid unnecessarily large source assets.
- Avoid blocking the main thread with expensive synchronous work. Move heavy transformations out of render and chunk or defer work where appropriate.
- Account for network/IPC failures, file permission denial, and interrupted operations.
- Test critical flows across supported viewports/window sizes and both light and dark themes.

## Accessibility and UX

- Every interactive element must have an accessible label, role, and sufficiently large interactive target.
- Do not use color as the only way to communicate status or validation errors.
- Support browser/system font scaling and avoid fixed-height text containers that truncate important content.
- Ensure focus order and error announcements make forms usable with screen readers and keyboard navigation.
- Confirm destructive actions and provide clear, reversible feedback when possible.

## Security and Privacy

- Store credentials and session tokens only in secure platform storage; never use plain `localStorage` or `sessionStorage` for secrets.
- Keep secret values in environment configuration and exclude them from version control.
- Validate and sanitize data received from external inputs, IPC/Tauri commands, file imports, and API responses.
- Request the minimum necessary permission and explain its purpose in context. Handle denial gracefully.
- Never log passwords, tokens, full personal data, or sensitive request/response bodies.
- Enforce authorization on the server or backend; client-side visibility checks are a UX layer, not a security boundary.

## Testing and Quality Checks

- Add or update tests for changed behavior, especially utilities, validation schemas, hooks, service error mapping, and important user flows.
- Test at least: happy path, validation failure, loading state, service failure, and permission/offline behavior when relevant.
- Run the relevant type check, lint, tests, and platform build checks after changes. Fix new warnings or explain any unavoidable existing warnings.
- Do not disable lint rules, type checks, or tests merely to make a change pass.

## Before Completing a Task

1. Confirm the implementation follows the folder and naming rules.
2. Confirm forms validate input cleanly (using React Hook Form + Zod when installed/appropriate) and prevent duplicate submission.
3. Reuse existing UI components or extract a shared one for repeated patterns.
4. Verify loading, empty, error, disabled, and offline/IPC-error states where applicable.
5. Check accessibility labels, interactive targets, keyboard navigation, and theme/viewport behavior.
6. Run relevant validation commands (`pnpm build`, `pnpm test`, and linter/formatter if configured) and report what was run.
7. Run the configured formatter (e.g. Prettier via `pnpm`) on modified files if available before handing off.
8. Summarize changed files, user-visible behavior, and known limitations.

## Avoid

- Do not use `npm` in this project.
- Do not add untyped `any`, ignored TypeScript errors, or broad lint disables.
- Do not duplicate components or form patterns already available in shared UI.
- Do not put business logic, API/IPC calls, or large validation schemas directly in pages.
- Do not render large dynamic lists without pagination or virtualization.
- Do not store secrets in source code or insecure storage.
- Do not hard-code locale-sensitive date, number, or currency formatting in individual pages.
- Do not make a control appear enabled while its action is pending.


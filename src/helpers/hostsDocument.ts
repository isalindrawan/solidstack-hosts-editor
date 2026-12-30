import type { HostsDocument } from "@/types/hostsApi";
import type { ThemePreference } from "@/types/settingsApi";

// Builds a composite lookup-metadata key combining an entry's id, IP, and hostname.
export function getLookupMetaKey(
  id: string,
  ip: string,
  hostname: string,
): string {
  return `${id}:${ip}:${hostname}`;
}

// Queries the browser media query to determine whether the OS prefers dark or light mode.
export function getSystemTheme(): "dark" | "light" {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

// Resolves a user theme preference ("system", "light", or "dark") to a concrete theme mode.
export function resolveTheme(preference: ThemePreference): "dark" | "light" {
  return preference === "system" ? getSystemTheme() : preference;
}

// Converts Windows CRLF line endings to LF so raw text comparisons stay platform-independent.
export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n/g, "\n");
}

// Performs a structural equality check across all nodes in two HostsDocument instances.
export function documentsEqual(a: HostsDocument, b: HostsDocument): boolean {
  if (a === b) return true;
  const aNodes = a.nodes;
  const bNodes = b.nodes;
  if (aNodes.length !== bNodes.length) return false;
  for (let i = 0; i < aNodes.length; i += 1) {
    const x = aNodes[i];
    const y = bNodes[i];
    if (x === y) continue;
    if (x.kind !== y.kind) return false;
    if (x.kind === "entry" && y.kind === "entry") {
      if (
        x.id !== y.id ||
        x.enabled !== y.enabled ||
        x.ip !== y.ip ||
        x.hostname !== y.hostname ||
        (x.comment ?? null) !== (y.comment ?? null)
      ) {
        return false;
      }
    } else if (x.kind !== "entry" && y.kind !== "entry") {
      if (x.raw !== y.raw) return false;
    }
  }
  return true;
}

// Returns true when a keyboard event originated inside a text input, textarea, select, or contenteditable element.
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { validateCustomDnsServerInput } from "@/helpers/dnsValidation";
import type { HostEntry, HostsDocument, LoadedHosts } from "@/types/hostsApi";

const SYSTEM_HOSTS_PATH = "C:\\Windows\\System32\\drivers\\etc\\hosts";

async function clickMenuItem(menuName: string, itemPattern: RegExp) {
  const trigger = screen.getByRole("menuitem", { name: menuName });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(trigger);
  const item = await screen.findByRole("menuitem", { name: itemPattern });
  fireEvent.click(item);
}

async function clickMenuCheckbox(menuName: string, itemPattern: RegExp) {
  const trigger = screen.getByRole("menuitem", { name: menuName });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  fireEvent.click(trigger);
  const item = await screen.findByRole("menuitemcheckbox", {
    name: itemPattern,
  });
  fireEvent.click(item);
  return item;
}

async function selectThemeFromMenu(themeLabel: "System" | "Light" | "Dark") {
  const viewTrigger = screen.getByRole("menuitem", { name: "View" });
  fireEvent.pointerDown(viewTrigger, { button: 0, ctrlKey: false });
  fireEvent.click(viewTrigger);
  const themeSubTrigger = await screen.findByRole("menuitem", {
    name: /theme/i,
  });
  fireEvent.pointerMove(themeSubTrigger);
  fireEvent.click(themeSubTrigger);
  const radio = await screen.findByRole("menuitemradio", { name: themeLabel });
  fireEvent.click(radio);
}

function switchViewTab(tabName: "Table View" | "Text View") {
  const tab = screen.getByRole("tab", { name: tabName });
  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.click(tab);
}

function getCodeMirrorText(): string {
  const textbox = screen.getByRole("textbox", {
    name: /raw hosts file content/i,
  });
  const view = EditorView.findFromDOM(textbox);
  if (!view) throw new Error("CodeMirror EditorView not found");
  return view.state.doc.toString();
}

function setCodeMirrorText(nextText: string) {
  const textbox = screen.getByRole("textbox", {
    name: /raw hosts file content/i,
  });
  const view = EditorView.findFromDOM(textbox);
  if (!view) throw new Error("CodeMirror EditorView not found");
  act(() => {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: nextText },
    });
  });
}

function mockMatchMedia(prefersDark: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-color-scheme: dark)" ? prefersDark : false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("App (Ticket 01: Startup, Hosts Table & Theme)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    clearMocks();
  });

  it("loads the system hosts file on startup and displays file path and parsed entries", async () => {
    mockIPC((cmd) => {
      if (cmd === "load_hosts") {
        return {
          path: SYSTEM_HOSTS_PATH,
          isSystemHosts: true,
          rawText: "",
          document: {
            nodes: [
              { kind: "comment", raw: "# Copyright (c) Microsoft Corp." },
              { kind: "blank", raw: "" },
              {
                kind: "entry",
                id: "entry-1",
                enabled: true,
                ip: "127.0.0.1",
                hostname: "localhost",
                comment: "loopback",
              },
              {
                kind: "entry",
                id: "entry-2",
                enabled: false,
                ip: "10.0.0.2",
                hostname: "staging.local",
                comment: "paused",
              },
              {
                kind: "entry",
                id: "entry-3",
                enabled: true,
                ip: "127.0.0.1",
                hostname: "site-a.local",
                comment: "dev cluster",
              },
              {
                kind: "entry",
                id: "entry-4",
                enabled: true,
                ip: "127.0.0.1",
                hostname: "site-b.local",
                comment: "dev cluster",
              },
            ],
          },
        };
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      return null;
    });

    render(<App />);

    expect(await screen.findByText(SYSTEM_HOSTS_PATH)).toBeInTheDocument();

    const rows = screen.getAllByRole("row");
    // 1 header row + 4 entry rows (prose comment and blank line are not table rows)
    expect(rows).toHaveLength(5);

    expect(screen.getByText("localhost")).toBeInTheDocument();
    expect(screen.getByText("loopback")).toBeInTheDocument();
    expect(screen.getByText("staging.local")).toBeInTheDocument();
    expect(screen.getByText("10.0.0.2")).toBeInTheDocument();
    expect(screen.getByText("paused")).toBeInTheDocument();
    expect(screen.getByText("site-a.local")).toBeInTheDocument();
    expect(screen.getByText("site-b.local")).toBeInTheDocument();

    expect(screen.getAllByText("Active")).toHaveLength(3);
    expect(screen.getAllByText("Disabled")).toHaveLength(1);
    expect(screen.queryByText(/Copyright/i)).not.toBeInTheDocument();
  });

  it("renders an empty state when the hosts file contains no entries", async () => {
    mockIPC((cmd) => {
      if (cmd === "load_hosts") {
        return {
          path: SYSTEM_HOSTS_PATH,
          isSystemHosts: true,
          rawText: "# Only comments\r\n",
          document: {
            nodes: [{ kind: "comment", raw: "# Only comments" }],
          },
        };
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      return null;
    });

    render(<App />);

    expect(await screen.findByText(/no host entries/i)).toBeInTheDocument();
  });

  it("renders an error state when loading the hosts file fails", async () => {
    mockIPC((cmd) => {
      if (cmd === "load_hosts") {
        throw "Failed to read hosts file: Access is denied";
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      return null;
    });

    render(<App />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/access is denied/i);
  });

  it("defaults to the Windows system theme and persists manual theme switches", async () => {
    mockMatchMedia(true);
    const savedThemes: string[] = [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return {
          path: SYSTEM_HOSTS_PATH,
          isSystemHosts: true,
          rawText: "",
          document: { nodes: [] },
        };
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      if (cmd === "save_settings") {
        const payload = args as { settings: { theme: string } };
        savedThemes.push(payload.settings.theme);
        return payload.settings;
      }
      return null;
    });

    render(<App />);

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
    });

    await selectThemeFromMenu("Light");

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("light");
      expect(document.documentElement.classList.contains("dark")).toBe(false);
      expect(savedThemes).toContain("light");
    });

    await selectThemeFromMenu("Dark");

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
      expect(document.documentElement.classList.contains("dark")).toBe(true);
      expect(savedThemes).toContain("dark");
    });
  });
});

function makeInitialHosts(): LoadedHosts {
  return {
    path: SYSTEM_HOSTS_PATH,
    isSystemHosts: true,
    rawText: "",
    document: {
      nodes: [
        { kind: "comment", raw: "# Header" },
        {
          kind: "entry",
          id: "entry-1",
          enabled: true,
          ip: "127.0.0.1",
          hostname: "localhost",
          comment: "loopback",
        },
        {
          kind: "entry",
          id: "entry-2",
          enabled: false,
          ip: "10.0.0.2",
          hostname: "staging.local",
          comment: "paused",
        },
      ],
    },
  };
}

function mockUpsertInMemory(
  doc: HostsDocument,
  ip: string,
  hostname: string,
  comment: string | null,
) {
  const normalized = hostname.trim().replace(/\.+$/, "").toLowerCase();
  const trimmedIp = ip.trim();
  const trimmedComment = comment?.trim() || null;

  const matches: number[] = [];
  let lastActive = -1;
  doc.nodes.forEach((node, idx) => {
    if (
      node.kind === "entry" &&
      node.hostname.trim().replace(/\.+$/, "").toLowerCase() === normalized
    ) {
      matches.push(idx);
      if (node.enabled) lastActive = idx;
    }
  });

  if (matches.length === 0) {
    const entry: HostEntry = {
      kind: "entry",
      id: `entry-${doc.nodes.length + 10}`,
      enabled: true,
      ip: trimmedIp,
      hostname: normalized,
      comment: trimmedComment,
    };
    return {
      document: { nodes: [...doc.nodes, entry] },
      entry,
      action: "added",
      removedDuplicates: 0,
    };
  }

  const survivorIdx = lastActive !== -1 ? lastActive : matches[matches.length - 1];
  const wasActive = lastActive !== -1;
  let updatedEntry!: HostEntry;
  const nextNodes = doc.nodes.flatMap((node, idx) => {
    if (idx === survivorIdx && node.kind === "entry") {
      updatedEntry = {
        ...node,
        ip: trimmedIp,
        enabled: true,
        comment: trimmedComment ?? node.comment,
      };
      return [updatedEntry];
    }
    if (matches.includes(idx)) return [];
    return [node];
  });

  return {
    document: { nodes: nextNodes },
    entry: updatedEntry,
    action: wasActive ? "updated" : "reenabled",
    removedDuplicates: matches.length - 1,
  };
}

describe("App (Ticket 02: Core Entry Editing, Upsert & Undo/Redo)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    clearMocks();
  });

  function setupMockIPC(
    upsertSpy?: (args: {
      document: HostsDocument;
      ip: string;
      hostname: string;
      comment: string | null;
    }) => void,
  ) {
    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      if (cmd === "upsert_host_entry") {
        const payload = args as {
          document: HostsDocument;
          ip: string;
          hostname: string;
          comment: string | null;
        };
        upsertSpy?.(payload);
        return mockUpsertInMemory(
          payload.document,
          payload.ip,
          payload.hostname,
          payload.comment,
        );
      }
      return null;
    });
  }

  it("supports Add Manual flow via upsert_host_entry for new and existing disabled entries", async () => {
    const upsertCalls: Array<{ ip: string; hostname: string; comment: string | null }> = [];
    setupMockIPC((args) => {
      upsertCalls.push({
        ip: args.ip,
        hostname: args.hostname,
        comment: args.comment,
      });
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    // Add a brand new entry
    fireEvent.click(screen.getByRole("button", { name: /add entry/i }));
    const dialog = screen.getByRole("dialog", { name: /add host entry/i });

    fireEvent.change(within(dialog).getByLabelText(/ip address/i), {
      target: { value: "10.0.0.99" },
    });
    fireEvent.change(within(dialog).getByLabelText(/hostname/i), {
      target: { value: "api.dev.local" },
    });
    fireEvent.change(within(dialog).getByLabelText(/comment/i), {
      target: { value: "local api" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^add$/i }));

    expect(await screen.findByText("api.dev.local")).toBeInTheDocument();
    expect(screen.getByText("10.0.0.99")).toBeInTheDocument();
    expect(screen.getByText("local api")).toBeInTheDocument();
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();
    expect(upsertCalls[0]).toEqual({
      ip: "10.0.0.99",
      hostname: "api.dev.local",
      comment: "local api",
    });

    // Upsert an existing disabled entry (staging.local) -> updates IP & auto-enables
    fireEvent.click(screen.getByRole("button", { name: /add entry/i }));
    const dialog2 = screen.getByRole("dialog", { name: /add host entry/i });
    fireEvent.change(within(dialog2).getByLabelText(/ip address/i), {
      target: { value: "10.0.0.55" },
    });
    fireEvent.change(within(dialog2).getByLabelText(/hostname/i), {
      target: { value: "STAGING.LOCAL" },
    });
    fireEvent.click(within(dialog2).getByRole("button", { name: /^add$/i }));

    await waitFor(() => {
      expect(screen.getByText("10.0.0.55")).toBeInTheDocument();
    });
    expect(screen.queryByText("10.0.0.2")).not.toBeInTheDocument();
    expect(screen.getAllByText("staging.local")).toHaveLength(1);
    expect(screen.queryByText("Disabled")).not.toBeInTheDocument();
  });

  it("edits an existing entry IP, hostname, and comment inline and supports cancel", async () => {
    setupMockIPC();
    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Start edit and cancel -> no change, not dirty
    fireEvent.click(screen.getByRole("button", { name: /edit localhost/i }));
    fireEvent.change(screen.getByLabelText(/edit ip address/i), {
      target: { value: "127.0.0.9" },
    });
    fireEvent.click(screen.getByRole("button", { name: /cancel edit/i }));

    expect(screen.getByText("127.0.0.1")).toBeInTheDocument();
    expect(screen.queryByText("127.0.0.9")).not.toBeInTheDocument();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    // Edit IP, hostname, and comment and save
    fireEvent.click(screen.getByRole("button", { name: /edit localhost/i }));
    fireEvent.change(screen.getByLabelText(/edit ip address/i), {
      target: { value: "127.0.0.2" },
    });
    fireEvent.change(screen.getByLabelText(/edit hostname/i), {
      target: { value: "local.dev" },
    });
    fireEvent.change(screen.getByLabelText(/edit comment/i), {
      target: { value: "updated comment" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect(screen.getByText("127.0.0.2")).toBeInTheDocument();
    expect(screen.getByText("local.dev")).toBeInTheDocument();
    expect(screen.getByText("updated comment")).toBeInTheDocument();
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();
  });

  it("toggles entry status in one click, deletes entries, and clears dirty indicator when reverted", async () => {
    setupMockIPC();
    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Toggle localhost from Active -> Disabled
    const toggleBtn = screen.getByRole("button", { name: /toggle localhost/i });
    expect(toggleBtn).toHaveTextContent("Active");
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveTextContent("Disabled");
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // Toggle back to Active -> dirty indicator clears
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveTextContent("Active");
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    // Delete staging.local
    fireEvent.click(screen.getByRole("button", { name: /delete staging\.local/i }));
    expect(screen.queryByText("staging.local")).not.toBeInTheDocument();
    expect(screen.getByText("1 entry")).toBeInTheDocument();
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();
  });

  it("supports full Undo and Redo via toolbar buttons and keyboard shortcuts", async () => {
    setupMockIPC();
    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    const undoBtn = screen.getByRole("button", { name: /^undo$/i });
    const redoBtn = screen.getByRole("button", { name: /^redo$/i });
    expect(undoBtn).toBeDisabled();
    expect(redoBtn).toBeDisabled();

    // Step 1: Toggle localhost
    fireEvent.click(screen.getByRole("button", { name: /toggle localhost/i }));
    expect(screen.getByRole("button", { name: /toggle localhost/i })).toHaveTextContent("Disabled");
    expect(undoBtn).toBeEnabled();
    expect(redoBtn).toBeDisabled();

    // Step 2: Delete staging.local
    fireEvent.click(screen.getByRole("button", { name: /delete staging\.local/i }));
    expect(screen.queryByText("staging.local")).not.toBeInTheDocument();

    // Undo step 2 via toolbar button
    fireEvent.click(undoBtn);
    expect(screen.getByText("staging.local")).toBeInTheDocument();
    expect(redoBtn).toBeEnabled();

    // Undo step 1 via Ctrl+Z -> back to initial clean state
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(screen.getByRole("button", { name: /toggle localhost/i })).toHaveTextContent("Active");
    expect(undoBtn).toBeDisabled();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    // Redo step 1 via Ctrl+Y
    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    expect(screen.getByRole("button", { name: /toggle localhost/i })).toHaveTextContent("Disabled");
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // Redo step 2 via Ctrl+Shift+Z
    fireEvent.keyDown(window, { key: "Z", ctrlKey: true, shiftKey: true });
    expect(screen.queryByText("staging.local")).not.toBeInTheDocument();
    expect(redoBtn).toBeDisabled();

    // Undo once via button, then make a new edit -> clears Redo stack
    fireEvent.click(undoBtn);
    expect(redoBtn).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /toggle staging\.local/i }));
    expect(redoBtn).toBeDisabled();
  });
});

const CUSTOM_HOSTS_PATH = "D:\\profiles\\dev-hosts";

describe("App (Ticket 03: Save, Open, Save As, Validation & Unsaved-Changes Guard)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    clearMocks();
  });

  it("saves the draft via toolbar Save and Ctrl+S, clearing the unsaved-changes indicator", async () => {
    const saveCalls: Array<{ path: string; document: HostsDocument }> = [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      if (cmd === "save_hosts") {
        const payload = args as { path: string; document: HostsDocument };
        saveCalls.push(payload);
        return {
          path: payload.path,
          isSystemHosts: payload.path === SYSTEM_HOSTS_PATH,
          rawText: "",
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Make an edit -> dirty
    fireEvent.click(screen.getByRole("button", { name: /toggle localhost/i }));
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // Click Save button
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(saveCalls).toHaveLength(1);
    });
    expect(saveCalls[0].path).toBe(SYSTEM_HOSTS_PATH);
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    // Make another edit and save via Ctrl+S
    fireEvent.click(screen.getByRole("button", { name: /toggle localhost/i }));
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "s", ctrlKey: true });

    await waitFor(() => {
      expect(saveCalls).toHaveLength(2);
    });
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
  });

  it("displays per-entry validation errors and blocks Save when backend rejects invalid entries", async () => {
    let attempt = 0;

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      if (cmd === "save_hosts") {
        attempt += 1;
        if (attempt === 1) {
          throw {
            kind: "validation",
            errors: [
              {
                entryId: "entry-1",
                field: "ip",
                message: "Invalid IP address '999.0.0.1'.",
              },
            ],
          };
        }
        const payload = args as { path: string; document: HostsDocument };
        return {
          path: payload.path,
          isSystemHosts: true,
          rawText: "",
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Edit localhost to have an invalid IP
    fireEvent.click(screen.getByRole("button", { name: /edit localhost/i }));
    fireEvent.change(screen.getByLabelText(/edit ip address/i), {
      target: { value: "999.0.0.1" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    // Try to Save -> blocked with validation error banner and row error
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/invalid ip address '999\.0\.0\.1'/i);
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // Row for entry-1 is marked invalid
    const invalidRow = screen.getByText("localhost").closest("tr");
    expect(invalidRow).toHaveAttribute("aria-invalid", "true");

    // Fix the IP -> validation error clears and next Save succeeds
    fireEvent.click(screen.getByRole("button", { name: /edit localhost/i }));
    fireEvent.change(screen.getByLabelText(/edit ip address/i), {
      target: { value: "127.0.0.2" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
    });
  });

  it("opens another hosts file via Open dialog and saves to a new path via Save As", async () => {
    const saveCalls: Array<{ path: string; document: HostsDocument }> = [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        const payload = args as { path?: string } | undefined;
        if (payload?.path === CUSTOM_HOSTS_PATH) {
          return {
            path: CUSTOM_HOSTS_PATH,
            isSystemHosts: false,
            rawText: "10.0.0.42\tcustom.local\r\n",
            document: {
              nodes: [
                {
                  kind: "entry",
                  id: "entry-1",
                  enabled: true,
                  ip: "10.0.0.42",
                  hostname: "custom.local",
                  comment: null,
                },
              ],
            },
          };
        }
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      if (cmd === "plugin:dialog|open") {
        return CUSTOM_HOSTS_PATH;
      }
      if (cmd === "plugin:dialog|save") {
        return "D:\\profiles\\exported-hosts";
      }
      if (cmd === "save_hosts") {
        const payload = args as { path: string; document: HostsDocument };
        saveCalls.push(payload);
        return {
          path: payload.path,
          isSystemHosts: false,
          rawText: "",
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText(SYSTEM_HOSTS_PATH)).toBeInTheDocument();

    // Open another file via File -> Open...
    await clickMenuItem("File", /open/i);

    expect(await screen.findByText(CUSTOM_HOSTS_PATH)).toBeInTheDocument();
    expect(screen.getByText("custom.local")).toBeInTheDocument();
    expect(screen.queryByText("localhost")).not.toBeInTheDocument();

    // Edit entry, then File -> Save As...
    fireEvent.click(screen.getByRole("button", { name: /toggle custom\.local/i }));
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    await clickMenuItem("File", /save as/i);

    expect(await screen.findByText("D:\\profiles\\exported-hosts")).toBeInTheDocument();
    expect(saveCalls).toHaveLength(1);
    expect(saveCalls[0].path).toBe("D:\\profiles\\exported-hosts");
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
  });

  it("prompts Save / Discard / Cancel when opening another file with unsaved changes", async () => {
    let openDialogCount = 0;
    let saveCount = 0;

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        const payload = args as { path?: string } | undefined;
        if (payload?.path === CUSTOM_HOSTS_PATH) {
          return {
            path: CUSTOM_HOSTS_PATH,
            isSystemHosts: false,
            rawText: "",
            document: {
              nodes: [
                {
                  kind: "entry",
                  id: "entry-1",
                  enabled: true,
                  ip: "10.0.0.88",
                  hostname: "opened.local",
                  comment: null,
                },
              ],
            },
          };
        }
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      if (cmd === "plugin:dialog|open") {
        openDialogCount += 1;
        return CUSTOM_HOSTS_PATH;
      }
      if (cmd === "save_hosts") {
        saveCount += 1;
        const payload = args as { path: string };
        return {
          path: payload.path,
          isSystemHosts: true,
          rawText: "",
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Dirty the draft
    fireEvent.click(screen.getByRole("button", { name: /toggle localhost/i }));

    // Attempt Open -> confirmation dialog appears; choose Cancel
    await clickMenuItem("File", /open/i);
    const cancelDialog = screen.getByRole("dialog", { name: /unsaved changes/i });
    fireEvent.click(within(cancelDialog).getByRole("button", { name: /^cancel$/i }));

    expect(screen.queryByRole("dialog", { name: /unsaved changes/i })).not.toBeInTheDocument();
    expect(openDialogCount).toBe(0);
    expect(screen.getByText("localhost")).toBeInTheDocument();

    // Attempt Open again -> choose Save -> saves then opens new file
    await clickMenuItem("File", /open/i);
    const saveDialog = screen.getByRole("dialog", { name: /unsaved changes/i });
    fireEvent.click(within(saveDialog).getByRole("button", { name: /^save$/i }));

    expect(await screen.findByText("opened.local")).toBeInTheDocument();
    expect(saveCount).toBe(1);
    expect(openDialogCount).toBe(1);

    // Dirty new file, attempt Open -> choose Discard -> opens without saving
    fireEvent.click(screen.getByRole("button", { name: /toggle opened\.local/i }));
    await clickMenuItem("File", /open/i);
    const discardDialog = screen.getByRole("dialog", { name: /unsaved changes/i });
    fireEvent.click(within(discardDialog).getByRole("button", { name: /^discard$/i }));

    await waitFor(() => {
      expect(openDialogCount).toBe(2);
    });
    expect(saveCount).toBe(1);
  });

  it("guards window close when unsaved changes exist and supports Cancel, Save, and Discard", async () => {
    let destroyCount = 0;
    let saveCount = 0;

    mockWindows("main");
    mockIPC(
      (cmd, args) => {
        if (cmd === "load_hosts") {
          return makeInitialHosts();
        }
        if (cmd === "load_settings") {
          return { theme: "system" };
        }
        if (cmd === "save_hosts") {
          saveCount += 1;
          const payload = args as { path: string };
          return {
            path: payload.path,
            isSystemHosts: true,
            rawText: "",
          };
        }
        if (cmd === "plugin:window|destroy") {
          destroyCount += 1;
          return null;
        }
        return null;
      },
      { shouldMockEvents: true },
    );

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Dirty the draft
    fireEvent.click(screen.getByRole("button", { name: /toggle localhost/i }));

    // Trigger close request -> blocked, confirmation dialog shown
    await emit("tauri://close-requested");

    const dialog = await screen.findByRole("dialog", { name: /unsaved changes/i });
    expect(destroyCount).toBe(0);

    // Cancel keeps window open
    fireEvent.click(within(dialog).getByRole("button", { name: /^cancel$/i }));
    expect(screen.queryByRole("dialog", { name: /unsaved changes/i })).not.toBeInTheDocument();
    expect(destroyCount).toBe(0);

    // Trigger close again -> Save saves and destroys window
    await emit("tauri://close-requested");
    const dialog2 = await screen.findByRole("dialog", { name: /unsaved changes/i });
    fireEvent.click(within(dialog2).getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(saveCount).toBe(1);
      expect(destroyCount).toBe(1);
    });
  });
});

function makeFilterBulkHosts(): LoadedHosts {
  return {
    path: SYSTEM_HOSTS_PATH,
    isSystemHosts: true,
    rawText: "",
    document: {
      nodes: [
        { kind: "comment", raw: "# Test hosts" },
        {
          kind: "entry",
          id: "entry-1",
          enabled: true,
          ip: "127.0.0.1",
          hostname: "localhost",
          comment: "loopback",
        },
        {
          kind: "entry",
          id: "entry-2",
          enabled: true,
          ip: "10.0.0.10",
          hostname: "api.example.com",
          comment: "primary api",
        },
        {
          kind: "entry",
          id: "entry-3",
          enabled: false,
          ip: "10.0.0.20",
          hostname: "API.EXAMPLE.COM",
          comment: "legacy staging",
        },
        {
          kind: "entry",
          id: "entry-4",
          enabled: true,
          ip: "192.168.1.50",
          hostname: "cdn.local",
          comment: "edge cache",
        },
        {
          kind: "entry",
          id: "entry-5",
          enabled: false,
          ip: "192.168.1.50",
          hostname: "cdn.local",
          comment: "backup copy",
        },
      ],
    },
  };
}

describe("App (Ticket 05: Search, Quick Filters & Multi-Select Bulk Actions)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    clearMocks();
  });

  function setupMockIPC() {
    mockIPC((cmd) => {
      if (cmd === "load_hosts") {
        return makeFilterBulkHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      return null;
    });
  }

  it("filters rows in real time case-insensitively across IP, hostname, and comment", async () => {
    setupMockIPC();
    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    const searchInput = screen.getByRole("searchbox", { name: /search/i });

    fireEvent.change(searchInput, { target: { value: "10.0.0.20" } });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText("API.EXAMPLE.COM")).toBeInTheDocument();
    expect(screen.queryByText("localhost")).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "api.example" } });
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText("api.example.com")).toBeInTheDocument();
    expect(screen.getByText("API.EXAMPLE.COM")).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "EDGE CACHE" } });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText("edge cache")).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "nonexistent-xyz" } });
    expect(screen.getByText(/no host entries match/i)).toBeInTheDocument();
    expect(searchInput).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "" } });
    expect(screen.getAllByRole("row")).toHaveLength(6);
  });

  it("displays live-counted quick filter chips, combines them with search, and badges duplicate/conflict rows", async () => {
    setupMockIPC();
    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    const allChip = screen.getByRole("button", { name: /^all\b/i });
    const activeChip = screen.getByRole("button", { name: /^active\b/i });
    const disabledChip = screen.getByRole("button", { name: /^disabled\b/i });
    const dupesChip = screen.getByRole("button", { name: /^duplicates\b/i });
    const conflictsChip = screen.getByRole("button", { name: /^conflicts\b/i });

    expect(allChip).toHaveTextContent("5");
    expect(activeChip).toHaveTextContent("3");
    expect(disabledChip).toHaveTextContent("2");
    expect(dupesChip).toHaveTextContent("2");
    expect(conflictsChip).toHaveTextContent("2");

    const localhostRow = screen.getByText("localhost").closest("tr")!;
    expect(within(localhostRow).queryByText(/duplicate|conflict/i)).not.toBeInTheDocument();

    const apiRow = screen.getByText("api.example.com").closest("tr")!;
    expect(within(apiRow).getByText(/conflict/i)).toBeInTheDocument();

    const cdnRows = screen.getAllByText("cdn.local").map((el) => el.closest("tr")!);
    expect(cdnRows).toHaveLength(2);
    for (const row of cdnRows) {
      expect(within(row).getByText(/duplicate/i)).toBeInTheDocument();
    }

    fireEvent.click(activeChip);
    expect(screen.getAllByRole("row")).toHaveLength(4);
    expect(screen.queryByText("API.EXAMPLE.COM")).not.toBeInTheDocument();

    fireEvent.click(disabledChip);
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText("API.EXAMPLE.COM")).toBeInTheDocument();

    fireEvent.click(dupesChip);
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.queryByText("localhost")).not.toBeInTheDocument();

    fireEvent.click(conflictsChip);
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(screen.getByText("api.example.com")).toBeInTheDocument();

    fireEvent.click(dupesChip);
    const searchInput = screen.getByRole("searchbox", { name: /search/i });
    fireEvent.change(searchInput, { target: { value: "cdn" } });
    expect(screen.getAllByRole("row")).toHaveLength(3);

    fireEvent.click(screen.getAllByRole("button", { name: /delete cdn\.local/i })[0]);
    expect(allChip).toHaveTextContent("4");
    expect(activeChip).toHaveTextContent("2");
    expect(dupesChip).toHaveTextContent("0");
    expect(conflictsChip).toHaveTextContent("2");
  });

  it("selects only currently visible filtered rows with header checkbox and supports bulk Enable, Disable, Delete with single-step Undo/Redo", async () => {
    setupMockIPC();
    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    expect(screen.queryByRole("region", { name: /bulk actions/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^disabled\b/i }));
    expect(screen.getAllByRole("row")).toHaveLength(3);

    const selectAll = screen.getByRole("checkbox", { name: /select all/i });
    fireEvent.click(selectAll);

    const bulkBar = screen.getByRole("region", { name: /bulk actions/i });
    expect(bulkBar).toHaveTextContent(/2 selected/i);

    fireEvent.click(within(bulkBar).getByRole("button", { name: /^enable$/i }));
    expect(screen.queryByRole("region", { name: /bulk actions/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^active\b/i })).toHaveTextContent("5");
    expect(screen.getByRole("button", { name: /^disabled\b/i })).toHaveTextContent("0");

    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    expect(screen.getByRole("button", { name: /^active\b/i })).toHaveTextContent("3");
    expect(screen.getByRole("button", { name: /^disabled\b/i })).toHaveTextContent("2");

    fireEvent.click(screen.getByRole("button", { name: /^redo$/i }));
    expect(screen.getByRole("button", { name: /^active\b/i })).toHaveTextContent("5");

    fireEvent.click(screen.getByRole("button", { name: /^all\b/i }));
    fireEvent.click(screen.getByRole("checkbox", { name: /select localhost/i }));
    const apiRow = screen.getByText("api.example.com").closest("tr")!;
    fireEvent.click(within(apiRow).getByRole("checkbox"));

    const bulkBar2 = screen.getByRole("region", { name: /bulk actions/i });
    expect(bulkBar2).toHaveTextContent(/2 selected/i);
    fireEvent.click(within(bulkBar2).getByRole("button", { name: /^disable$/i }));

    expect(screen.queryByRole("region", { name: /bulk actions/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^disabled\b/i })).toHaveTextContent("2");

    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    expect(screen.getByRole("button", { name: /^disabled\b/i })).toHaveTextContent("0");

    const searchInput = screen.getByRole("searchbox", { name: /search/i });
    fireEvent.change(searchInput, { target: { value: "api.example" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /select all/i }));

    const bulkBar3 = screen.getByRole("region", { name: /bulk actions/i });
    expect(bulkBar3).toHaveTextContent(/2 selected/i);
    fireEvent.click(within(bulkBar3).getByRole("button", { name: /^delete$/i }));

    expect(screen.queryByRole("region", { name: /bulk actions/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^all\b/i })).toHaveTextContent("3");

    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    expect(screen.getByRole("button", { name: /^all\b/i })).toHaveTextContent("5");
  });
});

function mockSerializeInMemory(doc: HostsDocument): string {
  if (doc.nodes.length === 0) return "";
  return (
    doc.nodes
      .map((node) => {
        if (node.kind === "blank" || node.kind === "comment") {
          return node.raw;
        }
        const prefix = node.enabled ? "" : "# ";
        const comment = node.comment?.trim() ? ` # ${node.comment.trim()}` : "";
        return `${prefix}${node.ip.trim()}\t${node.hostname.trim()}${comment}`;
      })
      .join("\r\n") + "\r\n"
  );
}

function mockParseRawInMemory(rawText: string): {
  document: HostsDocument;
  errors: Array<{ line: number; message: string }>;
} {
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  const nodes: HostsDocument["nodes"] = [];
  const errors: Array<{ line: number; message: string }> = [];
  let nextId = 1;

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;
    if (line.trim() === "") {
      nodes.push({ kind: "blank", raw: line });
      return;
    }
    const trimmed = line.trimStart();
    const isCommented = trimmed.startsWith("#");
    const content = isCommented ? trimmed.slice(1) : trimmed;
    const hashIdx = content.indexOf("#");
    const body = hashIdx >= 0 ? content.slice(0, hashIdx) : content;
    const comment =
      hashIdx >= 0 ? content.slice(hashIdx + 1).trim() || null : null;
    const tokens = body.trim().split(/\s+/).filter(Boolean);
    const ip = tokens[0] ?? "";
    const hostnames = tokens.slice(1);
    const validIp =
      /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) &&
      ip.split(".").every((part) => Number(part) <= 255);
    const validHosts =
      hostnames.length > 0 &&
      hostnames.every((h) => /^[a-zA-Z0-9.-]+$/.test(h) && !h.startsWith("-"));

    if (isCommented) {
      if (validIp && validHosts) {
        for (const hostname of hostnames) {
          nodes.push({
            kind: "entry",
            id: `entry-${nextId++}`,
            enabled: false,
            ip,
            hostname,
            comment,
          });
        }
      } else {
        nodes.push({ kind: "comment", raw: line });
      }
      return;
    }

    if (!validIp) {
      errors.push({ line: lineNum, message: `Invalid IP address '${ip}'.` });
      nodes.push({ kind: "comment", raw: line });
      return;
    }
    if (hostnames.length === 0) {
      errors.push({
        line: lineNum,
        message: "Missing hostname after IP address.",
      });
      nodes.push({ kind: "comment", raw: line });
      return;
    }
    if (!validHosts) {
      const bad = hostnames.find(
        (h) => !/^[a-zA-Z0-9.-]+$/.test(h) || h.startsWith("-"),
      );
      errors.push({ line: lineNum, message: `Invalid hostname '${bad}'.` });
      nodes.push({ kind: "comment", raw: line });
      return;
    }

    for (const hostname of hostnames) {
      nodes.push({
        kind: "entry",
        id: `entry-${nextId++}`,
        enabled: true,
        ip,
        hostname,
        comment,
      });
    }
  });

  return { document: { nodes }, errors };
}

describe("App (Ticket 07: Synchronized Raw Text View)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    clearMocks();
  });

  function setupRawViewIPC(saveSpy?: (payload: { path: string; document: HostsDocument }) => void) {
    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      if (cmd === "serialize_hosts") {
        const payload = args as { document: HostsDocument };
        return mockSerializeInMemory(payload.document);
      }
      if (cmd === "parse_raw_hosts") {
        const payload = args as { rawText: string };
        return mockParseRawInMemory(payload.rawText);
      }
      if (cmd === "save_hosts") {
        const payload = args as { path: string; document: HostsDocument };
        saveSpy?.(payload);
        return {
          path: payload.path,
          isSystemHosts: true,
          rawText: mockSerializeInMemory(payload.document),
        };
      }
      return null;
    });
  }

  it("switches between Table View and Raw Text View and syncs raw edits back to Table View", async () => {
    setupRawViewIPC();
    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    switchViewTab("Text View");

    await screen.findByRole("textbox", { name: /raw hosts file content/i });
    expect(getCodeMirrorText()).toBe(
      "# Header\n127.0.0.1\tlocalhost # loopback\n# 10.0.0.2\tstaging.local # paused\n",
    );
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    const edited =
      "# Header\n127.0.0.1\tlocalhost # loopback\n10.0.0.2\tstaging.local # resumed\n10.0.0.9\tapi.local # new\n";
    setCodeMirrorText(edited);
    expect(await screen.findByText(/unsaved changes/i)).toBeInTheDocument();

    switchViewTab("Table View");

    const table = await screen.findByRole("table");
    expect(within(table).getByText("api.local")).toBeInTheDocument();
    expect(within(table).getByText("10.0.0.9")).toBeInTheDocument();
    expect(within(table).getByText("resumed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /toggle staging\.local/i })).toHaveTextContent("Active");
  });

  it("blocks switching to Table View and blocks Save when Raw Text View has malformed active lines", async () => {
    const saves: Array<{ path: string; document: HostsDocument }> = [];
    setupRawViewIPC((payload) => saves.push(payload));

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    switchViewTab("Text View");
    await screen.findByRole("textbox", { name: /raw hosts file content/i });

    setCodeMirrorText("# Header\n999.0.0.1\tbad.local\n127.0.0.1\tlocalhost\n");

    switchViewTab("Table View");

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/line 2/i);
    expect(alert).toHaveTextContent(/999\.0\.0\.1/i);
    expect(
      screen.getByRole("textbox", { name: /raw hosts file content/i }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/line 2/i);
    });
    expect(saves).toHaveLength(0);

    setCodeMirrorText("# Header\n10.0.0.7\tgood.local\n127.0.0.1\tlocalhost\n");
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(saves).toHaveLength(1);
    });
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
  });

  it("records Raw Text View edits as a single reversible Undo/Redo step across view switches", async () => {
    setupRawViewIPC();
    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    switchViewTab("Text View");
    await screen.findByRole("textbox", { name: /raw hosts file content/i });

    setCodeMirrorText(
      "# Header\n127.0.0.1\tlocalhost # loopback\n# 10.0.0.2\tstaging.local # paused\n10.0.0.77\traw-added.local\n",
    );

    switchViewTab("Table View");
    const table = await screen.findByRole("table");
    expect(within(table).getByText("raw-added.local")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    expect(screen.queryByText("raw-added.local")).not.toBeInTheDocument();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    switchViewTab("Text View");
    await screen.findByRole("textbox", { name: /raw hosts file content/i });
    expect(getCodeMirrorText()).not.toContain("raw-added.local");

    fireEvent.click(screen.getByRole("button", { name: /^redo$/i }));
    await waitFor(() => {
      expect(getCodeMirrorText()).toContain("raw-added.local");
    });
  });
});

describe("App (Ticket 06: Duplicate & Conflict Removal with Preview Dialog)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    clearMocks();
  });

  it("shows clear feedback instead of an empty preview dialog when no duplicates or conflicts exist", async () => {
    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      if (cmd === "preview_duplicates") {
        const payload = args as { document: HostsDocument };
        return {
          groups: [],
          totalRemoved: 0,
          document: payload.document,
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    await clickMenuItem("Entries", /remove duplicates/i);

    expect(
      await screen.findByText(/no exact duplicates found/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("dialog", { name: /remove duplicates/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
  });

  it("opens Preview Dialog with survivor and reason badges, applies in one Undo/Redo transaction, and supports Cancel", async () => {
    const initialNodes: HostsDocument["nodes"] = [
      { kind: "comment", raw: "# Header" },
      {
        kind: "entry",
        id: "entry-1",
        enabled: false,
        ip: "10.0.0.1",
        hostname: "api.local",
        comment: "disabled copy",
      },
      {
        kind: "entry",
        id: "entry-2",
        enabled: true,
        ip: "10.0.0.2",
        hostname: "api.local",
        comment: "old ip",
      },
      {
        kind: "entry",
        id: "entry-3",
        enabled: true,
        ip: "10.0.0.3",
        hostname: "api.local",
        comment: "dup ip",
      },
      {
        kind: "entry",
        id: "entry-4",
        enabled: true,
        ip: "10.0.0.3",
        hostname: "API.LOCAL",
        comment: "survivor",
      },
      {
        kind: "entry",
        id: "entry-5",
        enabled: true,
        ip: "127.0.0.1",
        hostname: "localhost",
        comment: "loopback",
      },
    ];

    mockIPC((cmd) => {
      if (cmd === "load_hosts") {
        return {
          path: SYSTEM_HOSTS_PATH,
          isSystemHosts: true,
          rawText: "",
          document: { nodes: initialNodes },
        };
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      if (cmd === "preview_duplicates") {
        return {
          groups: [
            {
              ip: "10.0.0.3",
              hostname: "api.local",
              survivor: initialNodes[4],
              removed: [
                { entry: initialNodes[1], reason: "disabled_shadow" },
                { entry: initialNodes[3], reason: "exact_duplicate" },
              ],
            },
          ],
          totalRemoved: 2,
          document: {
            nodes: [initialNodes[0], initialNodes[2], initialNodes[4], initialNodes[5]],
          },
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();
    expect(screen.getByText("5 entries")).toBeInTheDocument();

    // Open Preview Dialog via Entries -> Remove Duplicates...
    await clickMenuItem("Entries", /remove duplicates/i);

    const dialog = await screen.findByRole("dialog", {
      name: /remove duplicates/i,
    });
    expect(dialog).toHaveTextContent(/removing 2 entries across 1 ip\+hostname pair/i);
    expect(within(dialog).getByText("Keep")).toBeInTheDocument();
    expect(within(dialog).getByText(/survivor/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/disabled shadow/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/exact duplicate/i)).toBeInTheDocument();

    // Cancel leaves draft untouched
    fireEvent.click(within(dialog).getByRole("button", { name: /^cancel$/i }));
    expect(
      screen.queryByRole("dialog", { name: /remove duplicates/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("5 entries")).toBeInTheDocument();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    // Re-open and confirm -> applies in a single Undo/Redo step
    await clickMenuItem("Entries", /remove duplicates/i);
    const dialog2 = await screen.findByRole("dialog", {
      name: /remove duplicates/i,
    });
    fireEvent.click(
      within(dialog2).getByRole("button", { name: /remove 2 entries/i }),
    );

    expect(
      screen.queryByRole("dialog", { name: /remove duplicates/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("3 entries")).toBeInTheDocument();
    expect(screen.getByText("survivor")).toBeInTheDocument();
    expect(screen.getByText("old ip")).toBeInTheDocument();
    expect(screen.queryByText("disabled copy")).not.toBeInTheDocument();
    expect(screen.queryByText("dup ip")).not.toBeInTheDocument();
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // Single Undo restores all removed entries and clears dirty state
    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    expect(screen.getByText("5 entries")).toBeInTheDocument();
    expect(screen.getByText("disabled copy")).toBeInTheDocument();
    expect(screen.getByText("dup ip")).toBeInTheDocument();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    // Single Redo re-applies deduplication
    fireEvent.click(screen.getByRole("button", { name: /^redo$/i }));
    expect(screen.getByText("3 entries")).toBeInTheDocument();
    expect(screen.queryByText("dup ip")).not.toBeInTheDocument();
    expect(screen.getByText("old ip")).toBeInTheDocument();
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();
  });
});

describe("App (Ticket 04: Auto-Backup Restore Dialog & DNS Cache Flush)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    clearMocks();
  });

  it("opens Restore Backup dialog, previews backups, and restores the selected backup", async () => {
    const readIds: string[] = [];
    const restoredIds: string[] = [];

    const backups = [
      {
        id: "hosts-20261229-071500-000-0002",
        filename: "hosts-20261229-071500-000-0002.bak",
        sourcePath: SYSTEM_HOSTS_PATH,
        createdAt: "2026-12-29T07:15:00.000Z",
        sizeBytes: 42,
      },
      {
        id: "hosts-20261229-071000-000-0001",
        filename: "hosts-20261229-071000-000-0001.bak",
        sourcePath: SYSTEM_HOSTS_PATH,
        createdAt: "2026-12-29T07:10:00.000Z",
        sizeBytes: 38,
      },
    ];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", autoFlushDns: true };
      }
      if (cmd === "list_backups") {
        return backups;
      }
      if (cmd === "read_backup") {
        const { backupId } = args as { backupId: string };
        readIds.push(backupId);
        const backup = backups.find((b) => b.id === backupId)!;
        const rawText =
          backupId === backups[0].id
            ? "10.0.0.20\tnewest-backup.local\r\n"
            : "10.0.0.10\tolder-backup.local\r\n";
        return { backup, rawText };
      }
      if (cmd === "restore_backup") {
        const { backupId } = args as { backupId: string };
        restoredIds.push(backupId);
        return {
          path: SYSTEM_HOSTS_PATH,
          isSystemHosts: true,
          rawText: "10.0.0.10\tolder-backup.local\r\n",
          backupId,
          flushResult: {
            success: true,
            message: "Successfully flushed the DNS Resolver Cache.",
          },
          document: {
            nodes: [
              {
                kind: "entry",
                id: "entry-1",
                enabled: true,
                ip: "10.0.0.10",
                hostname: "older-backup.local",
                comment: null,
              },
            ],
          },
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    await clickMenuItem("File", /restore backup/i);

    const dialog = await screen.findByRole("dialog", { name: /restore backup/i });
    expect(
      await within(dialog).findByText("10.0.0.20\tnewest-backup.local", {
        normalizer: (s) => s.trim(),
      }),
    ).toBeInTheDocument();
    expect(readIds).toEqual([backups[0].id]);

    // Select the older backup and verify preview updates
    fireEvent.click(within(dialog).getByRole("button", { name: /2026-12-29T07:10:00/i }));
    expect(
      await within(dialog).findByText("10.0.0.10\tolder-backup.local", {
        normalizer: (s) => s.trim(),
      }),
    ).toBeInTheDocument();
    expect(readIds).toEqual([backups[0].id, backups[1].id]);

    // Restore the selected backup
    fireEvent.click(within(dialog).getByRole("button", { name: /^restore$/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /restore backup/i })).not.toBeInTheDocument();
    });
    expect(restoredIds).toEqual([backups[1].id]);
    expect(await screen.findByText("older-backup.local")).toBeInTheDocument();
    expect(screen.queryByText("localhost")).not.toBeInTheDocument();
    expect(screen.getByText(/successfully flushed the dns resolver cache/i)).toBeInTheDocument();
  });

  it("persists Auto-flush DNS on Save toggle and passes flushDns to save_hosts", async () => {
    const savedSettings: Array<{ theme: string; autoFlushDns: boolean }> = [];
    const saveFlushFlags: Array<boolean | undefined> = [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", autoFlushDns: true };
      }
      if (cmd === "save_settings") {
        const payload = args as { settings: { theme: string; autoFlushDns: boolean } };
        savedSettings.push(payload.settings);
        return payload.settings;
      }
      if (cmd === "save_hosts") {
        const payload = args as { path: string; flushDns?: boolean };
        saveFlushFlags.push(payload.flushDns);
        return {
          path: payload.path,
          isSystemHosts: true,
          rawText: "",
          backup: null,
          flushResult: payload.flushDns
            ? { success: true, message: "Successfully flushed the DNS Resolver Cache." }
            : null,
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Save with auto-flush enabled -> passes flushDns: true and shows feedback
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => {
      expect(saveFlushFlags).toEqual([true]);
    });
    expect(screen.getByText(/successfully flushed the dns resolver cache/i)).toBeInTheDocument();

    // Disable auto-flush via DNS menu -> persists setting
    await clickMenuCheckbox("DNS", /auto-flush dns on save/i);
    await waitFor(() => {
      expect(savedSettings).toContainEqual(
        expect.objectContaining({ theme: "system", autoFlushDns: false }),
      );
    });

    // Save again -> passes flushDns: false
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => {
      expect(saveFlushFlags).toEqual([true, false]);
    });
  });

  it("supports manual Flush DNS button with success and error feedback", async () => {
    let flushCall = 0;

    mockIPC((cmd) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", autoFlushDns: true };
      }
      if (cmd === "flush_dns") {
        flushCall += 1;
        if (flushCall === 1) {
          return {
            success: true,
            message: "Successfully flushed the DNS Resolver Cache.",
          };
        }
        return {
          success: false,
          message: "DNS flush failed: access denied",
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    const flushBtn = screen.getByRole("button", { name: /^flush dns$/i });
    fireEvent.click(flushBtn);

    expect(
      await screen.findByText(/successfully flushed the dns resolver cache/i),
    ).toBeInTheDocument();

    fireEvent.click(flushBtn);

    expect(await screen.findByText(/dns flush failed: access denied/i)).toBeInTheDocument();
  });
});

describe("App (Ticket 08: DNS Lookup Presets, Single Add from URL & Row Re-lookup)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    clearMocks();
  });

  it("resolves a single IP via Add from URL, auto-applies undo-able upsert, shows metadata & persists selected DNS server", async () => {
    const savedSettings: Array<{ theme: string; selectedDnsServerId?: string }> = [];
    const lookupCalls: Array<{ input: string; server: { id: string; protocol: string } }> = [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", selectedDnsServerId: "cloudflare-doh" };
      }
      if (cmd === "save_settings") {
        const payload = args as { settings: { theme: string; selectedDnsServerId?: string } };
        savedSettings.push(payload.settings);
        return payload.settings;
      }
      if (cmd === "lookup_dns_single") {
        const payload = args as { input: string; server: { id: string; name: string; protocol: string } };
        lookupCalls.push({ input: payload.input, server: payload.server });
        return {
          input: payload.input,
          hostname: "api.example.com",
          records: [{ ip: "93.184.216.34", ttl: 300 }],
          serverId: payload.server.id,
          serverName: payload.server.name,
          error: null,
        };
      }
      if (cmd === "upsert_host_entry") {
        const payload = args as {
          document: HostsDocument;
          ip: string;
          hostname: string;
          comment: string | null;
        };
        return mockUpsertInMemory(
          payload.document,
          payload.ip,
          payload.hostname,
          payload.comment,
        );
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /add from url/i }));
    const dialog = screen.getByRole("dialog", { name: /add from url/i });

    const serverSelect = within(dialog).getByLabelText(/dns server/i);
    expect(serverSelect).toHaveValue("cloudflare-doh");

    // Switch DNS server -> persisted via save_settings
    fireEvent.change(serverSelect, { target: { value: "google-udp" } });
    await waitFor(() => {
      expect(savedSettings.some((s) => s.selectedDnsServerId === "google-udp")).toBe(true);
    });

    fireEvent.change(within(dialog).getByLabelText(/url or domain/i), {
      target: { value: "https://API.Example.com/v1?x=1" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^lookup$/i }));

    // Entry is immediately added, dialog closes, confirmation & row metadata appear
    expect(await screen.findByText("api.example.com")).toBeInTheDocument();
    expect(screen.getByText("93.184.216.34")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /add from url/i })).not.toBeInTheDocument();
    expect(lookupCalls[0]).toEqual({
      input: "https://API.Example.com/v1?x=1",
      server: expect.objectContaining({ id: "google-udp", protocol: "udp_tcp" }),
    });

    // Metadata shown in table row and confirmation feedback
    const addedRow = screen.getByText("api.example.com").closest("tr")!;
    expect(within(addedRow).getByText(/300s/i)).toBeInTheDocument();
    expect(within(addedRow).getByText(/google \(udp\/tcp\)/i)).toBeInTheDocument();
    expect(screen.getByText(/added api\.example\.com/i)).toBeInTheDocument();

    // Undo reverses the Add from URL upsert
    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    expect(screen.queryByText("api.example.com")).not.toBeInTheDocument();
  });

  it("opens compact multi-IP picker when lookup returns multiple IPs and applies chosen IP", async () => {
    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", selectedDnsServerId: "cloudflare-doh" };
      }
      if (cmd === "lookup_dns_single") {
        const payload = args as { input: string; server: { id: string; name: string } };
        return {
          input: payload.input,
          hostname: "multi.example.com",
          records: [
            { ip: "198.51.100.10", ttl: 60 },
            { ip: "198.51.100.20", ttl: 120 },
          ],
          serverId: payload.server.id,
          serverName: payload.server.name,
          error: null,
        };
      }
      if (cmd === "upsert_host_entry") {
        const payload = args as {
          document: HostsDocument;
          ip: string;
          hostname: string;
          comment: string | null;
        };
        return mockUpsertInMemory(
          payload.document,
          payload.ip,
          payload.hostname,
          payload.comment,
        );
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /add from url/i }));
    const dialog = screen.getByRole("dialog", { name: /add from url/i });
    fireEvent.change(within(dialog).getByLabelText(/url or domain/i), {
      target: { value: "multi.example.com" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^lookup$/i }));

    // Multi-IP picker opens with both IPs, TTLs, and Use First IP button
    const picker = await screen.findByRole("dialog", { name: /select ip/i });
    expect(within(picker).getByText("198.51.100.10")).toBeInTheDocument();
    expect(within(picker).getByText("198.51.100.20")).toBeInTheDocument();
    expect(within(picker).getByText(/60s/i)).toBeInTheDocument();
    expect(within(picker).getByText(/120s/i)).toBeInTheDocument();
    expect(within(picker).getByRole("button", { name: /use first ip/i })).toBeInTheDocument();

    // Pick the second IP specifically
    const selectButtons = within(picker).getAllByRole("button", { name: /^select$/i });
    fireEvent.click(selectButtons[1]);

    expect(await screen.findByText("multi.example.com")).toBeInTheDocument();
    expect(screen.getByText("198.51.100.20")).toBeInTheDocument();
    expect(screen.queryByText("198.51.100.10")).not.toBeInTheDocument();
  });

  it("shows clear error feedback on lookup failure without altering the draft", async () => {
    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", selectedDnsServerId: "cloudflare-doh" };
      }
      if (cmd === "lookup_dns_single") {
        const payload = args as { input: string; server: { id: string; name: string } };
        return {
          input: payload.input,
          hostname: "missing.invalid",
          records: [],
          serverId: payload.server.id,
          serverName: payload.server.name,
          error: "Domain not found (NXDOMAIN).",
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /add from url/i }));
    const dialog = screen.getByRole("dialog", { name: /add from url/i });
    fireEvent.change(within(dialog).getByLabelText(/url or domain/i), {
      target: { value: "missing.invalid" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /^lookup$/i }));

    const alert = await within(dialog).findByRole("alert");
    expect(alert).toHaveTextContent(/nxdomain/i);
    expect(screen.queryByText("missing.invalid")).not.toBeInTheDocument();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
  });

  it("supports per-row Re-lookup for both single-IP auto-update and multi-IP picker", async () => {
    let callCount = 0;

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", selectedDnsServerId: "quad9-doh" };
      }
      if (cmd === "lookup_dns_single") {
        callCount += 1;
        const payload = args as { input: string; server: { id: string; name: string } };
        if (callCount === 1) {
          return {
            input: payload.input,
            hostname: payload.input,
            records: [{ ip: "10.0.0.77", ttl: 180 }],
            serverId: payload.server.id,
            serverName: payload.server.name,
            error: null,
          };
        }
        return {
          input: payload.input,
          hostname: payload.input,
          records: [
            { ip: "203.0.113.1", ttl: 45 },
            { ip: "203.0.113.2", ttl: 90 },
          ],
          serverId: payload.server.id,
          serverName: payload.server.name,
          error: null,
        };
      }
      if (cmd === "upsert_host_entry") {
        const payload = args as {
          document: HostsDocument;
          ip: string;
          hostname: string;
          comment: string | null;
        };
        return mockUpsertInMemory(
          payload.document,
          payload.ip,
          payload.hostname,
          payload.comment,
        );
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("staging.local")).toBeInTheDocument();

    // Re-lookup disabled staging.local -> single IP updates in place, preserving Disabled state
    fireEvent.click(screen.getByRole("button", { name: /re-lookup staging\.local/i }));

    await waitFor(() => {
      expect(screen.getByText("10.0.0.77")).toBeInTheDocument();
    });
    const stagingRow = screen.getByText("staging.local").closest("tr")!;
    expect(within(stagingRow).getByText("Disabled")).toBeInTheDocument();
    expect(within(stagingRow).getByText(/180s/i)).toBeInTheDocument();
    expect(within(stagingRow).getByText(/quad9 \(doh\)/i)).toBeInTheDocument();

    // Re-lookup localhost -> returns 2 IPs -> opens picker -> click "Use First IP"
    fireEvent.click(screen.getByRole("button", { name: /re-lookup localhost/i }));
    const picker = await screen.findByRole("dialog", { name: /select ip/i });
    fireEvent.click(within(picker).getByRole("button", { name: /use first ip/i }));

    await waitFor(() => {
      expect(screen.getByText("203.0.113.1")).toBeInTheDocument();
    });
  });
});

describe("App (Ticket 10: Bulk Add from URL, Parallel Lookup & Batch Review)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    clearMocks();
  });

  it("supports Bulk Add from URL with multi-line input, multi-IP dropdown, single-transaction Apply All, metadata, and Undo/Redo", async () => {
    const bulkCalls: Array<{ inputs: string[]; server: { id: string; name: string } }> = [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", selectedDnsServerId: "cloudflare-doh" };
      }
      if (cmd === "lookup_dns_bulk") {
        const payload = args as { inputs: string[]; server: { id: string; name: string } };
        bulkCalls.push(payload);
        return [
          {
            input: "https://alpha.example.com/path",
            hostname: "alpha.example.com",
            records: [{ ip: "93.184.216.34", ttl: 300 }],
            serverId: payload.server.id,
            serverName: payload.server.name,
            error: null,
          },
          {
            input: "staging.local",
            hostname: "staging.local",
            records: [{ ip: "10.0.0.99", ttl: 180 }],
            serverId: payload.server.id,
            serverName: payload.server.name,
            error: null,
          },
          {
            input: "multi.example.com",
            hostname: "multi.example.com",
            records: [
              { ip: "198.51.100.10", ttl: 60 },
              { ip: "198.51.100.20", ttl: 120 },
            ],
            serverId: payload.server.id,
            serverName: payload.server.name,
            error: null,
          },
        ];
      }
      if (cmd === "upsert_host_entry") {
        const payload = args as {
          document: HostsDocument;
          ip: string;
          hostname: string;
          comment: string | null;
        };
        return mockUpsertInMemory(
          payload.document,
          payload.ip,
          payload.hostname,
          payload.comment,
        );
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /add from url/i }));
    const dialog = screen.getByRole("dialog", { name: /add from url/i });

    // Switch to Bulk mode
    fireEvent.click(within(dialog).getByRole("button", { name: /^bulk$/i }));

    const textarea = within(dialog).getByLabelText(/urls or domains/i);
    fireEvent.change(textarea, {
      target: {
        value: "https://alpha.example.com/path\n\nstaging.local\nmulti.example.com",
      },
    });

    fireEvent.click(within(dialog).getByRole("button", { name: /lookup all/i }));

    // Batch review displays single-IP ready rows and multi-IP inline select defaulting to first IP
    expect(await within(dialog).findByText("alpha.example.com")).toBeInTheDocument();
    expect(within(dialog).getByText("93.184.216.34")).toBeInTheDocument();
    expect(within(dialog).getByText(/300s/i)).toBeInTheDocument();

    const multiIpSelect = within(dialog).getByLabelText(/select ip for multi\.example\.com/i);
    expect(multiIpSelect).toHaveValue("198.51.100.10");

    // Switch multi-IP selection to second IP
    fireEvent.change(multiIpSelect, { target: { value: "198.51.100.20" } });
    expect(multiIpSelect).toHaveValue("198.51.100.20");

    expect(bulkCalls).toHaveLength(1);
    expect(bulkCalls[0].inputs).toEqual([
      "https://alpha.example.com/path",
      "",
      "staging.local",
      "multi.example.com",
    ]);

    // Apply All upserts all ready entries as a single Undo/Redo transaction
    fireEvent.click(within(dialog).getByRole("button", { name: /apply all/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /add from url/i })).not.toBeInTheDocument();
    });

    expect(screen.getByText("alpha.example.com")).toBeInTheDocument();
    expect(screen.getByText("93.184.216.34")).toBeInTheDocument();
    expect(screen.getByText("multi.example.com")).toBeInTheDocument();
    expect(screen.getByText("198.51.100.20")).toBeInTheDocument();
    expect(screen.queryByText("198.51.100.10")).not.toBeInTheDocument();

    const stagingRow = screen.getByText("staging.local").closest("tr")!;
    expect(within(stagingRow).getByText("10.0.0.99")).toBeInTheDocument();
    expect(within(stagingRow).getByText("Active")).toBeInTheDocument();
    expect(within(stagingRow).getByText(/180s/i)).toBeInTheDocument();
    expect(within(stagingRow).getByText(/cloudflare \(doh\)/i)).toBeInTheDocument();

    expect(screen.getByText(/applied 3 entries \(2 added, 1 updated\)/i)).toBeInTheDocument();

    // Single Undo reverts all 3 bulk changes at once
    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    expect(screen.queryByText("alpha.example.com")).not.toBeInTheDocument();
    expect(screen.queryByText("multi.example.com")).not.toBeInTheDocument();
    const revertedStaging = screen.getByText("staging.local").closest("tr")!;
    expect(within(revertedStaging).getByText("10.0.0.2")).toBeInTheDocument();
    expect(within(revertedStaging).getByText("Disabled")).toBeInTheDocument();

    // Single Redo restores all 3 bulk changes at once
    fireEvent.click(screen.getByRole("button", { name: /^redo$/i }));
    expect(screen.getByText("alpha.example.com")).toBeInTheDocument();
    expect(screen.getByText("multi.example.com")).toBeInTheDocument();
    expect(screen.getByText("10.0.0.99")).toBeInTheDocument();
  });

  it("handles failed bulk lookups with per-row Retry and Skip controls", async () => {
    const singleRetryCalls: string[] = [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", selectedDnsServerId: "cloudflare-doh" };
      }
      if (cmd === "lookup_dns_bulk") {
        const payload = args as { server: { id: string; name: string } };
        return [
          {
            input: "good.example.com",
            hostname: "good.example.com",
            records: [{ ip: "203.0.113.5", ttl: 120 }],
            serverId: payload.server.id,
            serverName: payload.server.name,
            error: null,
          },
          {
            input: "flaky.example.com",
            hostname: "flaky.example.com",
            records: [],
            serverId: payload.server.id,
            serverName: payload.server.name,
            error: "DNS lookup timed out.",
          },
          {
            input: "missing.invalid",
            hostname: "missing.invalid",
            records: [],
            serverId: payload.server.id,
            serverName: payload.server.name,
            error: "Domain not found (NXDOMAIN).",
          },
        ];
      }
      if (cmd === "lookup_dns_single") {
        const payload = args as { input: string; server: { id: string; name: string } };
        singleRetryCalls.push(payload.input);
        return {
          input: payload.input,
          hostname: "flaky.example.com",
          records: [{ ip: "203.0.113.9", ttl: 60 }],
          serverId: payload.server.id,
          serverName: payload.server.name,
          error: null,
        };
      }
      if (cmd === "upsert_host_entry") {
        const payload = args as {
          document: HostsDocument;
          ip: string;
          hostname: string;
          comment: string | null;
        };
        return mockUpsertInMemory(
          payload.document,
          payload.ip,
          payload.hostname,
          payload.comment,
        );
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /add from url/i }));
    const dialog = screen.getByRole("dialog", { name: /add from url/i });
    fireEvent.click(within(dialog).getByRole("button", { name: /^bulk$/i }));

    fireEvent.change(within(dialog).getByLabelText(/urls or domains/i), {
      target: {
        value: "good.example.com\nflaky.example.com\nmissing.invalid",
      },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /lookup all/i }));

    expect(await within(dialog).findByText(/dns lookup timed out/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/nxdomain/i)).toBeInTheDocument();

    // Skip missing.invalid
    fireEvent.click(within(dialog).getByRole("button", { name: /skip missing\.invalid/i }));
    expect(within(dialog).getByText("Skipped")).toBeInTheDocument();

    // Retry flaky.example.com -> succeeds and becomes Ready
    fireEvent.click(within(dialog).getByRole("button", { name: /retry flaky\.example\.com/i }));
    expect(await within(dialog).findByText("203.0.113.9")).toBeInTheDocument();
    expect(singleRetryCalls).toEqual(["flaky.example.com"]);

    // Apply All adds good.example.com and flaky.example.com, skipping missing.invalid
    fireEvent.click(within(dialog).getByRole("button", { name: /apply all/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /add from url/i })).not.toBeInTheDocument();
    });

    expect(screen.getByText("good.example.com")).toBeInTheDocument();
    expect(screen.getByText("203.0.113.5")).toBeInTheDocument();
    expect(screen.getByText("flaky.example.com")).toBeInTheDocument();
    expect(screen.getByText("203.0.113.9")).toBeInTheDocument();
    expect(screen.queryByText("missing.invalid")).not.toBeInTheDocument();
    expect(screen.getByText(/applied 2 entries \(2 added, 0 updated\)/i)).toBeInTheDocument();
  });
});

describe("App (Ticket 09: Custom DNS Server Management & Persistence)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    clearMocks();
  });

  it("adds custom DoH and UDP/TCP servers, protects presets, persists via save_settings, and uses custom server for lookup", async () => {
    const savedSettingsCalls: Array<{
      theme: string;
      autoFlushDns: boolean;
      selectedDnsServerId?: string;
      customDnsServers?: Array<{
        id: string;
        name: string;
        protocol: string;
        endpoint: string;
        builtin: boolean;
      }>;
    }> = [];
    const lookupServers: Array<{ id: string; name: string; protocol: string; endpoint: string }> =
      [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return {
          theme: "system",
          autoFlushDns: true,
          selectedDnsServerId: "cloudflare-doh",
          customDnsServers: [],
        };
      }
      if (cmd === "save_settings") {
        const payload = args as { settings: (typeof savedSettingsCalls)[number] };
        savedSettingsCalls.push(payload.settings);
        return payload.settings;
      }
      if (cmd === "lookup_dns_single") {
        const payload = args as {
          input: string;
          server: { id: string; name: string; protocol: string; endpoint: string };
        };
        lookupServers.push(payload.server);
        return {
          input: payload.input,
          hostname: "corp.internal",
          records: [{ ip: "10.20.30.40", ttl: 120 }],
          serverId: payload.server.id,
          serverName: payload.server.name,
          error: null,
        };
      }
      if (cmd === "upsert_host_entry") {
        const payload = args as {
          document: HostsDocument;
          ip: string;
          hostname: string;
          comment: string | null;
        };
        return mockUpsertInMemory(
          payload.document,
          payload.ip,
          payload.hostname,
          payload.comment,
        );
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Open Add from URL modal -> click Manage DNS Servers
    fireEvent.click(screen.getByRole("button", { name: /add from url/i }));
    const urlDialog = screen.getByRole("dialog", { name: /add from url/i });
    fireEvent.click(within(urlDialog).getByRole("button", { name: /manage dns servers/i }));

    const manager = await screen.findByRole("dialog", { name: /manage dns servers/i });

    // Built-in presets are listed read-only with no delete buttons
    expect(within(manager).getByText("Cloudflare (DoH)")).toBeInTheDocument();
    expect(
      within(manager).queryByRole("button", { name: /delete cloudflare \(doh\)/i }),
    ).not.toBeInTheDocument();

    // Add custom DoH server
    fireEvent.change(within(manager).getByLabelText(/server name/i), {
      target: { value: "NextDNS Personal" },
    });
    fireEvent.change(within(manager).getByLabelText(/protocol/i), {
      target: { value: "doh" },
    });
    fireEvent.change(within(manager).getByLabelText(/endpoint/i), {
      target: { value: "https://dns.nextdns.io/abc123" },
    });
    fireEvent.click(within(manager).getByRole("button", { name: /add server/i }));

    expect(await within(manager).findByText("NextDNS Personal")).toBeInTheDocument();

    // Add custom UDP/TCP server without explicit port
    fireEvent.change(within(manager).getByLabelText(/server name/i), {
      target: { value: "Office LAN" },
    });
    fireEvent.change(within(manager).getByLabelText(/protocol/i), {
      target: { value: "udp_tcp" },
    });
    fireEvent.change(within(manager).getByLabelText(/endpoint/i), {
      target: { value: "10.0.0.53" },
    });
    fireEvent.click(within(manager).getByRole("button", { name: /add server/i }));

    expect(await within(manager).findByText("Office LAN")).toBeInTheDocument();
    expect(savedSettingsCalls[savedSettingsCalls.length - 1].customDnsServers).toEqual([
      expect.objectContaining({
        name: "NextDNS Personal",
        protocol: "doh",
        endpoint: "https://dns.nextdns.io/abc123",
        builtin: false,
      }),
      expect.objectContaining({
        name: "Office LAN",
        protocol: "udp_tcp",
        endpoint: "10.0.0.53",
        builtin: false,
      }),
    ]);

    // Close manager -> custom servers appear immediately in Add from URL selector (both Single and Bulk)
    fireEvent.click(within(manager).getByRole("button", { name: /^close$/i }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: /manage dns servers/i })).not.toBeInTheDocument();
    });

    // Verify Bulk mode selector also includes custom servers
    fireEvent.click(within(urlDialog).getByRole("button", { name: /^bulk$/i }));
    const bulkServerSelect = within(urlDialog).getByLabelText(/dns server/i) as HTMLSelectElement;
    expect(
      Array.from(bulkServerSelect.options).some((o) =>
        o.textContent?.includes("Office LAN"),
      ),
    ).toBe(true);
    fireEvent.click(within(urlDialog).getByRole("button", { name: /^single$/i }));

    const serverSelect = within(urlDialog).getByLabelText(/dns server/i) as HTMLSelectElement;
    const officeOption = Array.from(serverSelect.options).find((o) =>
      o.textContent?.includes("Office LAN"),
    );
    expect(officeOption).toBeDefined();

    fireEvent.change(serverSelect, { target: { value: officeOption!.value } });
    fireEvent.change(within(urlDialog).getByLabelText(/url or domain/i), {
      target: { value: "corp.internal" },
    });
    fireEvent.click(within(urlDialog).getByRole("button", { name: /^lookup$/i }));

    expect(await screen.findByText("corp.internal")).toBeInTheDocument();
    expect(lookupServers[0]).toEqual(
      expect.objectContaining({
        name: "Office LAN",
        protocol: "udp_tcp",
        endpoint: "10.0.0.53",
      }),
    );
  });

  it("shows clear inline validation errors for empty names, non-HTTPS DoH URLs, and malformed UDP/TCP addresses", async () => {
    let saveCalls = 0;

    mockIPC((cmd) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return {
          theme: "system",
          autoFlushDns: true,
          selectedDnsServerId: "cloudflare-doh",
          customDnsServers: [],
        };
      }
      if (cmd === "save_settings") {
        saveCalls += 1;
        return null;
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    await clickMenuItem("DNS", /dns servers/i);
    const manager = await screen.findByRole("dialog", { name: /manage dns servers/i });

    // Empty name
    fireEvent.change(within(manager).getByLabelText(/endpoint/i), {
      target: { value: "https://dns.example.com/dns-query" },
    });
    fireEvent.click(within(manager).getByRole("button", { name: /add server/i }));
    expect(within(manager).getByRole("alert")).toHaveTextContent(/name/i);

    // Non-HTTPS DoH URL
    fireEvent.change(within(manager).getByLabelText(/server name/i), {
      target: { value: "Insecure DoH" },
    });
    fireEvent.change(within(manager).getByLabelText(/protocol/i), {
      target: { value: "doh" },
    });
    fireEvent.change(within(manager).getByLabelText(/endpoint/i), {
      target: { value: "http://dns.example.com/dns-query" },
    });
    fireEvent.click(within(manager).getByRole("button", { name: /add server/i }));
    expect(within(manager).getByRole("alert")).toHaveTextContent(/https/i);

    // Malformed UDP/TCP endpoint
    fireEvent.change(within(manager).getByLabelText(/server name/i), {
      target: { value: "Bad UDP" },
    });
    fireEvent.change(within(manager).getByLabelText(/protocol/i), {
      target: { value: "udp_tcp" },
    });
    fireEvent.change(within(manager).getByLabelText(/endpoint/i), {
      target: { value: "not-an-ip:abc" },
    });
    fireEvent.click(within(manager).getByRole("button", { name: /add server/i }));
    expect(within(manager).getByRole("alert")).toHaveTextContent(/ipv4|ipv6/i);

    expect(saveCalls).toBe(0);
  });

  it("edits an existing custom server and falls back to default DoH preset when deleting the selected custom server", async () => {
    const savedSettingsCalls: Array<{
      selectedDnsServerId?: string;
      customDnsServers?: Array<{
        id: string;
        name: string;
        protocol: string;
        endpoint: string;
        builtin: boolean;
      }>;
    }> = [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return {
          theme: "system",
          autoFlushDns: true,
          selectedDnsServerId: "custom-1",
          customDnsServers: [
            {
              id: "custom-1",
              name: "Home Pi-hole",
              protocol: "udp_tcp",
              endpoint: "192.168.1.2",
              builtin: false,
            },
          ],
        };
      }
      if (cmd === "save_settings") {
        const payload = args as { settings: (typeof savedSettingsCalls)[number] };
        savedSettingsCalls.push(payload.settings);
        return payload.settings;
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    await clickMenuItem("DNS", /dns servers/i);
    const manager = await screen.findByRole("dialog", { name: /manage dns servers/i });
    expect(within(manager).getByText("Home Pi-hole")).toBeInTheDocument();

    // Edit existing custom server
    fireEvent.click(within(manager).getByRole("button", { name: /edit home pi-hole/i }));
    fireEvent.change(within(manager).getByLabelText(/server name/i), {
      target: { value: "Home Pi-hole Updated" },
    });
    fireEvent.change(within(manager).getByLabelText(/endpoint/i), {
      target: { value: "192.168.1.2:5353" },
    });
    fireEvent.click(within(manager).getByRole("button", { name: /save changes/i }));

    expect(await within(manager).findByText("Home Pi-hole Updated")).toBeInTheDocument();
    expect(within(manager).getByText("192.168.1.2:5353")).toBeInTheDocument();
    expect(savedSettingsCalls[0].customDnsServers).toEqual([
      expect.objectContaining({
        id: "custom-1",
        name: "Home Pi-hole Updated",
        endpoint: "192.168.1.2:5353",
      }),
    ]);

    // Delete the currently selected custom server -> falls back to cloudflare-doh
    fireEvent.click(
      within(manager).getByRole("button", { name: /delete home pi-hole updated/i }),
    );

    await waitFor(() => {
      expect(within(manager).queryByText("Home Pi-hole Updated")).not.toBeInTheDocument();
    });
    const lastSave = savedSettingsCalls[savedSettingsCalls.length - 1];
    expect(lastSave.customDnsServers).toEqual([]);
    expect(lastSave.selectedDnsServerId).toBe("cloudflare-doh");

    // Verify Add from URL selector now has cloudflare-doh selected
    fireEvent.click(within(manager).getByRole("button", { name: /^close$/i }));
    fireEvent.click(screen.getByRole("button", { name: /add from url/i }));
    const urlDialog = screen.getByRole("dialog", { name: /add from url/i });
    expect(within(urlDialog).getByLabelText(/dns server/i)).toHaveValue("cloudflare-doh");
  });
});

describe("App (Code Review Regression Tests)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
  });

  afterEach(() => {
    clearMocks();
  });

  it("updates only the clicked row in place on Re-lookup without calling upsert_host_entry or removing duplicate siblings", async () => {
    let upsertCalls = 0;
    let lookupCalls = 0;

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return {
          path: SYSTEM_HOSTS_PATH,
          isSystemHosts: true,
          rawText: "",
          document: {
            nodes: [
              {
                kind: "entry",
                id: "entry-1",
                enabled: false,
                ip: "10.0.0.1",
                hostname: "dup.local",
                comment: "first",
              },
              {
                kind: "entry",
                id: "entry-2",
                enabled: true,
                ip: "10.0.0.2",
                hostname: "dup.local",
                comment: "second",
              },
            ],
          },
        };
      }
      if (cmd === "load_settings") {
        return { theme: "system", selectedDnsServerId: "cloudflare-doh" };
      }
      if (cmd === "lookup_dns_single") {
        lookupCalls += 1;
        const payload = args as { input: string; server: { id: string; name: string } };
        if (lookupCalls === 1) {
          return {
            input: payload.input,
            hostname: payload.input,
            records: [{ ip: "198.51.100.10", ttl: 60 }],
            serverId: payload.server.id,
            serverName: payload.server.name,
            error: null,
          };
        }
        return {
          input: payload.input,
          hostname: payload.input,
          records: [
            { ip: "198.51.100.20", ttl: 90 },
            { ip: "198.51.100.21", ttl: 120 },
          ],
          serverId: payload.server.id,
          serverName: payload.server.name,
          error: null,
        };
      }
      if (cmd === "upsert_host_entry") {
        upsertCalls += 1;
        return null;
      }
      return null;
    });

    render(<App />);
    const relookupButtons = await screen.findAllByRole("button", {
      name: /re-lookup dup\.local/i,
    });
    expect(relookupButtons).toHaveLength(2);

    // Single-IP Re-lookup on first (disabled) row preserves Disabled and leaves sibling intact
    fireEvent.click(relookupButtons[0]);
    await waitFor(() => {
      expect(screen.getByText("198.51.100.10")).toBeInTheDocument();
    });
    expect(screen.getByText("10.0.0.2")).toBeInTheDocument();
    const firstRow = screen.getByText("198.51.100.10").closest("tr")!;
    expect(within(firstRow).getByText("Disabled")).toBeInTheDocument();

    // Multi-IP picker Re-lookup on second (active) row updates only that row
    fireEvent.click(
      screen.getAllByRole("button", { name: /re-lookup dup\.local/i })[1],
    );
    const picker = await screen.findByRole("dialog", { name: /select ip/i });
    fireEvent.click(within(picker).getAllByRole("button", { name: /^select$/i })[1]);

    await waitFor(() => {
      expect(screen.getByText("198.51.100.21")).toBeInTheDocument();
    });
    expect(screen.getByText("198.51.100.10")).toBeInTheDocument();
    expect(upsertCalls).toBe(0);
  });

  it("does not display stale DNS lookup metadata after manual edit or undo + reused entry ID", async () => {
    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", selectedDnsServerId: "cloudflare-doh" };
      }
      if (cmd === "lookup_dns_single") {
        const payload = args as { input: string; server: { id: string; name: string } };
        return {
          input: payload.input,
          hostname: "fresh.example.com",
          records: [{ ip: "93.184.216.34", ttl: 300 }],
          serverId: payload.server.id,
          serverName: payload.server.name,
          error: null,
        };
      }
      if (cmd === "upsert_host_entry") {
        const payload = args as {
          document: HostsDocument;
          ip: string;
          hostname: string;
          comment: string | null;
        };
        return mockUpsertInMemory(
          payload.document,
          payload.ip,
          payload.hostname,
          payload.comment,
        );
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Add from URL -> shows TTL metadata
    fireEvent.click(screen.getByRole("button", { name: /add from url/i }));
    const urlDialog = screen.getByRole("dialog", { name: /add from url/i });
    fireEvent.change(within(urlDialog).getByLabelText(/url or domain/i), {
      target: { value: "fresh.example.com" },
    });
    fireEvent.click(within(urlDialog).getByRole("button", { name: /^lookup$/i }));
    const freshHost = await screen.findByText("fresh.example.com");
    const freshRow = freshHost.closest("tr")!;
    expect(within(freshRow).getByText(/ttl 300s/i)).toBeInTheDocument();

    // Manually edit IP -> metadata clears
    fireEvent.click(screen.getByRole("button", { name: /edit fresh\.example\.com/i }));
    fireEvent.change(screen.getByLabelText(/edit ip address/i), {
      target: { value: "10.99.99.99" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    expect(screen.getByText("10.99.99.99")).toBeInTheDocument();
    expect(within(freshRow).queryByText(/ttl 300s/i)).not.toBeInTheDocument();

    // Undo twice (back to before DNS add), then manually add a new entry reusing the same entry ID
    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    expect(screen.queryByText("fresh.example.com")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /add entry/i }));
    const addDialog = screen.getByRole("dialog", { name: /add host entry/i });
    fireEvent.change(within(addDialog).getByLabelText(/ip address/i), {
      target: { value: "10.1.2.3" },
    });
    fireEvent.change(within(addDialog).getByLabelText(/hostname/i), {
      target: { value: "manual.local" },
    });
    fireEvent.click(within(addDialog).getByRole("button", { name: /^add$/i }));

    const manualHost = await screen.findByText("manual.local");
    const manualRow = manualHost.closest("tr")!;
    expect(within(manualRow).queryByText(/ttl 300s/i)).not.toBeInTheDocument();
  });

  it("reverts uncommitted Raw Text View edits on Undo without popping history and syncs normalized rawText on Save", async () => {
    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", autoFlushDns: false };
      }
      if (cmd === "serialize_hosts") {
        const payload = args as { document: HostsDocument };
        return mockSerializeInMemory(payload.document);
      }
      if (cmd === "parse_raw_hosts") {
        const payload = args as { rawText: string };
        return mockParseRawInMemory(payload.rawText);
      }
      if (cmd === "save_hosts") {
        return {
          path: SYSTEM_HOSTS_PATH,
          isSystemHosts: true,
          rawText: "127.0.0.1\tlocalhost # normalized\r\n",
          backup: null,
          flushResult: null,
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Make a table edit so history.past is non-empty
    fireEvent.click(screen.getByRole("button", { name: /toggle staging\.local/i }));
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // Switch to Text View and introduce an uncommitted invalid edit
    switchViewTab("Text View");
    await screen.findByRole("textbox", { name: /raw hosts file content/i });
    const baseline = getCodeMirrorText();
    setCodeMirrorText("999.999.1.1 bad.local\n");
    switchViewTab("Table View");
    expect(await screen.findByRole("alert")).toHaveTextContent(/raw text syntax error/i);

    // Undo reverts uncommitted raw edits and clears syntax errors without popping history.past
    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    expect(getCodeMirrorText()).toBe(baseline);
    expect(screen.queryByText(/raw text syntax error/i)).not.toBeInTheDocument();

    // Edit raw text validly and Save -> CodeMirror syncs to normalized saved.rawText
    setCodeMirrorText("127.0.0.1   localhost # normalized\n");
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    await waitFor(() => {
      expect(getCodeMirrorText()).toBe("127.0.0.1\tlocalhost # normalized\n");
    });
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
  });

  it("surfaces Bulk Apply All errors inside BulkUrlPanel and disables Lookup All / Apply All while retrying", async () => {
    let resolveRetry!: (value: unknown) => void;
    const retryPromise = new Promise((resolve) => {
      resolveRetry = resolve;
    });

    mockIPC((cmd) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", selectedDnsServerId: "cloudflare-doh" };
      }
      if (cmd === "lookup_dns_bulk") {
        return [
          {
            input: "ok.example.com",
            hostname: "ok.example.com",
            records: [{ ip: "93.184.216.34", ttl: 120 }],
            serverId: "cloudflare-doh",
            serverName: "Cloudflare (DoH)",
            error: null,
          },
          {
            input: "flaky.example.com",
            hostname: "flaky.example.com",
            records: [],
            serverId: "cloudflare-doh",
            serverName: "Cloudflare (DoH)",
            error: "DNS server failure (SERVFAIL).",
          },
        ];
      }
      if (cmd === "lookup_dns_single") {
        return retryPromise;
      }
      if (cmd === "upsert_host_entry") {
        throw "Simulated bulk apply failure";
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /add from url/i }));
    const dialog = screen.getByRole("dialog", { name: /add from url/i });
    fireEvent.click(within(dialog).getByRole("button", { name: /^bulk$/i }));

    fireEvent.change(within(dialog).getByLabelText(/urls or domains/i), {
      target: { value: "ok.example.com\nflaky.example.com" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: /lookup all/i }));

    expect(await within(dialog).findByText("ok.example.com")).toBeInTheDocument();

    // Start row retry -> Lookup All and Apply All must be disabled while retrying
    fireEvent.click(within(dialog).getByRole("button", { name: /retry flaky\.example\.com/i }));
    expect(within(dialog).getByRole("button", { name: /lookup all/i })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: /apply all/i })).toBeDisabled();

    // Resolve retry -> buttons re-enable
    resolveRetry({
      input: "flaky.example.com",
      hostname: "flaky.example.com",
      records: [{ ip: "93.184.216.35", ttl: 60 }],
      serverId: "cloudflare-doh",
      serverName: "Cloudflare (DoH)",
      error: null,
    });
    expect(await within(dialog).findByText("93.184.216.35")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: /apply all \(2\)/i })).not.toBeDisabled();

    // Apply All failure must surface inside the modal's inline alert
    fireEvent.click(within(dialog).getByRole("button", { name: /apply all \(2\)/i }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      /simulated bulk apply failure/i,
    );
  });

  it("ignores stale read_backup responses when switching backup selection rapidly and guards Restore Backup on unsaved changes", async () => {
    let resolveSlowBackup!: (value: unknown) => void;
    const slowBackupPromise = new Promise((resolve) => {
      resolveSlowBackup = resolve;
    });

    const backup1 = {
      id: "backup-1",
      filename: "hosts-1.bak",
      sourcePath: SYSTEM_HOSTS_PATH,
      createdAt: "2026-01-02T10:00:00Z",
      sizeBytes: 30,
    };
    const backup2 = {
      id: "backup-2",
      filename: "hosts-2.bak",
      sourcePath: SYSTEM_HOSTS_PATH,
      createdAt: "2026-01-01T10:00:00Z",
      sizeBytes: 30,
    };

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system", autoFlushDns: true };
      }
      if (cmd === "list_backups") {
        return [backup1, backup2];
      }
      if (cmd === "read_backup") {
        const { backupId } = args as { backupId: string };
        if (backupId === "backup-1") {
          return slowBackupPromise;
        }
        return {
          backup: backup2,
          rawText: "10.0.0.2\tnewer-selected.local\r\n",
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Make an unsaved edit -> Restore Backup prompts Unsaved Changes
    fireEvent.click(screen.getByRole("button", { name: /toggle localhost/i }));
    await clickMenuItem("File", /restore backup/i);

    const unsavedDialog = await screen.findByRole("dialog", {
      name: /unsaved changes/i,
    });
    expect(unsavedDialog).toHaveTextContent(/before restoring a backup/i);

    // Cancel keeps dialog closed
    fireEvent.click(within(unsavedDialog).getByRole("button", { name: /^cancel$/i }));
    expect(screen.queryByRole("dialog", { name: /restore backup/i })).not.toBeInTheDocument();

    // Discard opens Restore Backup dialog (starts loading backup-1 slowly)
    await clickMenuItem("File", /restore backup/i);
    const unsavedDialog2 = await screen.findByRole("dialog", {
      name: /unsaved changes/i,
    });
    fireEvent.click(within(unsavedDialog2).getByRole("button", { name: /^discard$/i }));

    const restoreDialog = await screen.findByRole("dialog", {
      name: /restore backup/i,
    });
    // Click backup-2 while backup-1 is still in flight
    fireEvent.click(await within(restoreDialog).findByText("2026-01-01T10:00:00Z"));
    expect(
      await within(restoreDialog).findByText(/newer-selected\.local/i),
    ).toBeInTheDocument();

    // Now resolve slow backup-1 -> must NOT overwrite backup-2's preview
    resolveSlowBackup({
      backup: backup1,
      rawText: "10.0.0.1\tstale-preview.local\r\n",
    });
    await waitFor(() => {
      expect(
        within(restoreDialog).getByText(/newer-selected\.local/i),
      ).toBeInTheDocument();
    });
    expect(
      within(restoreDialog).queryByText(/stale-preview\.local/i),
    ).not.toBeInTheDocument();
  });

  it("allows selecting the active DNS server directly from DnsServersDialog for Table View Re-lookup", async () => {
    const savedServerIds: string[] = [];
    const lookupServerIds: string[] = [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return {
          theme: "system",
          autoFlushDns: true,
          selectedDnsServerId: "cloudflare-doh",
          customDnsServers: [],
        };
      }
      if (cmd === "save_settings") {
        const payload = args as { settings: { selectedDnsServerId: string } };
        savedServerIds.push(payload.settings.selectedDnsServerId);
        return payload.settings;
      }
      if (cmd === "lookup_dns_single") {
        const payload = args as { input: string; server: { id: string; name: string } };
        lookupServerIds.push(payload.server.id);
        return {
          input: payload.input,
          hostname: payload.input,
          records: [{ ip: "203.0.113.88", ttl: 100 }],
          serverId: payload.server.id,
          serverName: payload.server.name,
          error: null,
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    await clickMenuItem("DNS", /dns servers/i);
    const manager = await screen.findByRole("dialog", {
      name: /manage dns servers/i,
    });

    fireEvent.click(
      within(manager).getByRole("button", { name: /select google \(doh\)/i }),
    );
    await waitFor(() => {
      expect(savedServerIds).toContain("google-doh");
    });

    fireEvent.click(within(manager).getByRole("button", { name: /^close$/i }));
    fireEvent.click(screen.getByRole("button", { name: /re-lookup localhost/i }));

    await waitFor(() => {
      expect(lookupServerIds).toEqual(["google-doh"]);
    });
  });

  it("validates DoH trailing-dot hostnames identically to backend", () => {
    expect(
      validateCustomDnsServerInput(
        "FQDN DoH",
        "doh",
        "https://dns.example.com./dns-query",
      ),
    ).toBeNull();
    expect(
      validateCustomDnsServerInput(
        "Double Dot DoH",
        "doh",
        "https://dns.example.com../dns-query",
      ),
    ).not.toBeNull();
    expect(
      validateCustomDnsServerInput("Root Dot DoH", "doh", "https://./dns-query"),
    ).not.toBeNull();
  });

  it("paginates large hosts lists at 200 rows per page and resets page on search", async () => {
    const manyNodes = Array.from({ length: 205 }, (_, i) => ({
      kind: "entry" as const,
      id: `entry-${i + 1}`,
      enabled: true,
      ip: "127.0.0.1",
      hostname: `host-${String(i + 1).padStart(3, "0")}.local`,
      comment: null,
    }));

    mockIPC((cmd) => {
      if (cmd === "load_hosts") {
        return {
          path: SYSTEM_HOSTS_PATH,
          isSystemHosts: true,
          rawText: "",
          document: { nodes: manyNodes },
        };
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("host-001.local")).toBeInTheDocument();
    expect(screen.queryByText("host-201.local")).not.toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: /table pagination/i });
    expect(screen.getByText("Showing 1–200 of 205")).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "1" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(within(nav).getByRole("button", { name: "2" })).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole("button", { name: "2" }));
    expect(screen.getByText("host-201.local")).toBeInTheDocument();
    expect(screen.queryByText("host-001.local")).not.toBeInTheDocument();
    expect(screen.getByText("Showing 201–205 of 205")).toBeInTheDocument();

    // Searching filters across all entries and resets back to page 1
    fireEvent.change(screen.getByRole("searchbox", { name: /search/i }), {
      target: { value: "host-005" },
    });
    expect(screen.getByText("host-005.local")).toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: /table pagination/i }),
    ).not.toBeInTheDocument();
  });

  it("paginates Remove Duplicates preview at 50 groups per page with numbered pagination", async () => {
    const groups = Array.from({ length: 55 }, (_, i) => {
      const host = `dup-${String(i + 1).padStart(3, "0")}.local`;
      return {
        ip: "10.0.0.2",
        hostname: host,
        survivor: {
          kind: "entry" as const,
          id: `keep-${i + 1}`,
          enabled: true,
          ip: "10.0.0.2",
          hostname: host,
          comment: null,
        },
        removed: [
          {
            entry: {
              kind: "entry" as const,
              id: `rm-${i + 1}`,
              enabled: true,
              ip: "10.0.0.2",
              hostname: host,
              comment: null,
            },
            reason: "exact_duplicate" as const,
          },
        ],
      };
    });

    mockIPC((cmd) => {
      if (cmd === "load_hosts") {
        return makeInitialHosts();
      }
      if (cmd === "load_settings") {
        return { theme: "system" };
      }
      if (cmd === "preview_duplicates") {
        return {
          groups,
          totalRemoved: 55,
          document: { nodes: [] },
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    await clickMenuItem("Entries", /remove duplicates/i);

    const dialog = await screen.findByRole("dialog", {
      name: /remove duplicates/i,
    });
    expect(within(dialog).getAllByText("dup-001.local").length).toBeGreaterThan(0);
    expect(within(dialog).queryByText("dup-051.local")).not.toBeInTheDocument();

    const nav = within(dialog).getByRole("navigation", {
      name: /duplicate preview pagination/i,
    });
    expect(within(dialog).getByText("Showing 1–50 of 55 groups")).toBeInTheDocument();

    fireEvent.click(within(nav).getByRole("button", { name: "2" }));
    expect(within(dialog).getAllByText("dup-051.local").length).toBeGreaterThan(0);
    expect(within(dialog).queryByText("dup-001.local")).not.toBeInTheDocument();
  });
});

describe("App (v2 Redesign: Export, Backup, Import, Resolve Conflicts & Guardrails)", () => {
  beforeEach(() => {
    mockMatchMedia(false);
    delete document.documentElement.dataset.theme;
    document.documentElement.classList.remove("dark");
  });

  afterEach(() => {
    clearMocks();
  });

  it("supports Export without changing active file path and blocks Export on malformed Text View edits", async () => {
    const exportCalls: Array<{ path: string; document: HostsDocument }> = [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") return makeInitialHosts();
      if (cmd === "load_settings") return { theme: "system" };
      if (cmd === "serialize_hosts") return "127.0.0.1\tlocalhost\r\n";
      if (cmd === "parse_raw_hosts") {
        const { rawText } = args as { rawText: string };
        if (rawText.includes("bad-ip")) {
          return {
            document: { nodes: [] },
            errors: [{ line: 1, message: "Invalid IP address 'bad-ip'." }],
          };
        }
        return { document: makeInitialHosts().document, errors: [] };
      }
      if (cmd === "plugin:dialog|save") return "D:\\exports\\hosts-copy.txt";
      if (cmd === "export_hosts") {
        const payload = args as { path: string; document: HostsDocument };
        exportCalls.push(payload);
        return payload.path;
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Switch to Text View, introduce malformed line -> Export is blocked
    switchViewTab("Text View");
    await screen.findByRole("textbox", { name: /raw hosts file content/i });
    setCodeMirrorText("bad-ip broken.local\n");
    fireEvent.click(screen.getByRole("button", { name: /^export$/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/bad-ip/i);
    expect(exportCalls).toHaveLength(0);

    // Fix text -> Export succeeds and keeps active path on system hosts
    setCodeMirrorText("127.0.0.1\tlocalhost\n");
    fireEvent.click(screen.getByRole("button", { name: /^export$/i }));

    expect(
      await screen.findByText(/exported hosts file to d:\\exports\\hosts-copy\.txt/i),
    ).toBeInTheDocument();
    expect(exportCalls).toHaveLength(1);
    expect(screen.getByText(SYSTEM_HOSTS_PATH)).toBeInTheDocument();
  });

  it("supports Manual Backup preserving unsaved state and surfaces error when disk file is missing", async () => {
    let shouldFail = false;

    mockIPC((cmd) => {
      if (cmd === "load_hosts") return makeInitialHosts();
      if (cmd === "load_settings") return { theme: "system" };
      if (cmd === "create_backup") {
        if (shouldFail) throw "Cannot back up file: file does not exist.";
        return {
          id: "hosts-20261230-090000-0001",
          filename: "hosts-20261230-090000-0001.bak",
          sourcePath: SYSTEM_HOSTS_PATH,
          createdAt: "2026-12-30T09:00:00Z",
          sizeBytes: 64,
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Dirty the editor first
    fireEvent.click(screen.getByRole("button", { name: /toggle localhost/i }));
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^backup$/i }));
    expect(
      await screen.findByText(/backup created: hosts-20261230-090000-0001/i),
    ).toBeInTheDocument();
    // Must preserve dirty state
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // Error case when disk file missing
    shouldFail = true;
    fireEvent.click(screen.getByRole("button", { name: /^backup$/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /file does not exist/i,
    );
  });

  it("supports Import (Merge & Replace) with skipped malformed line warnings and Undo", async () => {
    mockIPC((cmd) => {
      if (cmd === "load_hosts") return makeInitialHosts();
      if (cmd === "load_settings") return { theme: "system" };
      if (cmd === "plugin:dialog|open") return "D:\\imports\\extra.hosts";
      if (cmd === "read_hosts_for_import") {
        return {
          path: "D:\\imports\\extra.hosts",
          entryCount: 1,
          errors: [{ line: 2, message: "Invalid IP address 'oops'." }],
          document: {
            nodes: [
              {
                kind: "entry",
                id: "entry-1",
                enabled: true,
                ip: "10.10.0.5",
                hostname: "imported.local",
                comment: "from file",
              },
            ],
          },
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Import -> Merge
    fireEvent.click(screen.getByRole("button", { name: /^import$/i }));
    const dialog = await screen.findByRole("dialog", {
      name: /import hosts file/i,
    });
    expect(dialog).toHaveTextContent(/1 entry/i);
    expect(dialog).toHaveTextContent(/line 2: invalid ip address/i);

    fireEvent.click(within(dialog).getByRole("button", { name: /merge/i }));
    expect(await screen.findByText("imported.local")).toBeInTheDocument();
    expect(screen.getByText("localhost")).toBeInTheDocument();
    expect(screen.getByText(SYSTEM_HOSTS_PATH)).toBeInTheDocument();
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    // Undo reverts Merge
    fireEvent.click(screen.getByRole("button", { name: /^undo$/i }));
    expect(screen.queryByText("imported.local")).not.toBeInTheDocument();

    // Import -> Replace while entry-1 is selected & being edited inline -> must clear stale editDraft & selectedIds
    fireEvent.click(screen.getByRole("checkbox", { name: /select localhost/i }));
    fireEvent.click(screen.getByRole("button", { name: /edit localhost/i }));
    expect(screen.getByLabelText(/edit ip address/i)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /bulk actions/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^import$/i }));
    const dialog2 = await screen.findByRole("dialog", {
      name: /import hosts file/i,
    });
    fireEvent.click(within(dialog2).getByRole("button", { name: /replace/i }));
    expect(await screen.findByText("imported.local")).toBeInTheDocument();
    expect(screen.queryByText("localhost")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/edit ip address/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /bulk actions/i })).not.toBeInTheDocument();
    expect(screen.getByText(SYSTEM_HOSTS_PATH)).toBeInTheDocument();
  });

  it("supports interactive Resolve Conflicts with IP picker and Skip / Keep all", async () => {
    const resolvePayloads: unknown[] = [];

    mockIPC((cmd, args) => {
      if (cmd === "load_hosts") {
        return {
          path: SYSTEM_HOSTS_PATH,
          isSystemHosts: true,
          rawText: "",
          document: {
            nodes: [
              {
                kind: "entry",
                id: "entry-1",
                enabled: true,
                ip: "1.1.1.1",
                hostname: "api.local",
                comment: "old",
              },
              {
                kind: "entry",
                id: "entry-2",
                enabled: true,
                ip: "2.2.2.2",
                hostname: "api.local",
                comment: "new",
              },
            ],
          },
        };
      }
      if (cmd === "load_settings") return { theme: "system" };
      if (cmd === "preview_conflicts") {
        return {
          totalConflictingEntries: 2,
          groups: [
            {
              groupKey: "api.local:ipv4",
              hostname: "api.local",
              ipFamily: "ipv4",
              defaultCanonicalIp: "2.2.2.2",
              options: [
                {
                  canonicalIp: "1.1.1.1",
                  entryIds: ["entry-1"],
                  representative: {
                    kind: "entry",
                    id: "entry-1",
                    enabled: true,
                    ip: "1.1.1.1",
                    hostname: "api.local",
                    comment: "old",
                  },
                },
                {
                  canonicalIp: "2.2.2.2",
                  entryIds: ["entry-2"],
                  representative: {
                    kind: "entry",
                    id: "entry-2",
                    enabled: true,
                    ip: "2.2.2.2",
                    hostname: "api.local",
                    comment: "new",
                  },
                },
              ],
            },
          ],
        };
      }
      if (cmd === "resolve_conflicts") {
        const payload = args as { choices: unknown };
        resolvePayloads.push(payload.choices);
        return {
          removedCount: 1,
          document: {
            nodes: [
              {
                kind: "entry",
                id: "entry-1",
                enabled: true,
                ip: "1.1.1.1",
                hostname: "api.local",
                comment: "old",
              },
            ],
          },
        };
      }
      return null;
    });

    render(<App />);
    expect(await screen.findByText("1.1.1.1")).toBeInTheDocument();

    await clickMenuItem("Entries", /resolve conflicts/i);
    const dialog = await screen.findByRole("dialog", {
      name: /resolve conflicts/i,
    });

    // Select 1.1.1.1 instead of default 2.2.2.2
    fireEvent.click(within(dialog).getByLabelText(/1\.1\.1\.1/i));
    fireEvent.click(
      within(dialog).getByRole("button", { name: /resolve conflicts \(remove 1\)/i }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: /resolve conflicts/i }),
      ).not.toBeInTheDocument();
    });
    expect(resolvePayloads).toEqual([
      [{ groupKey: "api.local:ipv4", chosenCanonicalIp: "1.1.1.1" }],
    ]);
    expect(screen.getByText("1.1.1.1")).toBeInTheDocument();
    expect(screen.queryByText("2.2.2.2")).not.toBeInTheDocument();
  });

  it("sorts table columns view-only (asc -> desc -> original), resets to page 1, and does not dirty the file", async () => {
    const manyNodes = Array.from({ length: 205 }, (_, i) => ({
      kind: "entry" as const,
      id: `entry-${i + 1}`,
      enabled: true,
      ip: `10.0.0.${i + 1}`,
      hostname: `host-${String(205 - i).padStart(3, "0")}.local`,
      comment: null,
    }));

    mockIPC((cmd) => {
      if (cmd === "load_hosts") {
        return {
          path: SYSTEM_HOSTS_PATH,
          isSystemHosts: true,
          rawText: "",
          document: { nodes: manyNodes },
        };
      }
      if (cmd === "load_settings") return { theme: "system" };
      return null;
    });

    render(<App />);
    expect(await screen.findByText("host-205.local")).toBeInTheDocument();

    // Jump to page 2 first
    const nav = screen.getByRole("navigation", { name: /table pagination/i });
    fireEvent.click(within(nav).getByRole("button", { name: "2" }));
    expect(screen.getByText("host-005.local")).toBeInTheDocument();

    // Click Hostname sort -> asc (resets to page 1 -> host-001.local appears first)
    const hostnameSortBtn = screen.getByRole("button", {
      name: /sort by hostname/i,
    });
    const hostnameHeader = hostnameSortBtn.closest("th")!;
    expect(hostnameHeader).toHaveAttribute("aria-sort", "none");

    fireEvent.click(hostnameSortBtn);
    expect(hostnameHeader).toHaveAttribute("aria-sort", "ascending");
    expect(screen.getByText("host-001.local")).toBeInTheDocument();
    expect(screen.getByText("Showing 1–200 of 205")).toBeInTheDocument();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();

    // Click Hostname sort again -> desc (host-205.local first)
    fireEvent.click(hostnameSortBtn);
    expect(hostnameHeader).toHaveAttribute("aria-sort", "descending");
    expect(screen.getByText("host-205.local")).toBeInTheDocument();
    expect(screen.queryByText("host-001.local")).not.toBeInTheDocument();

    // Third click -> original order (aria-sort returns to "none")
    fireEvent.click(hostnameSortBtn);
    expect(hostnameHeader).toHaveAttribute("aria-sort", "none");
    expect(screen.getByText("host-205.local")).toBeInTheDocument();
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
  });

  it("opens About dialog from Menubar with SolidStack Hosts Editor metadata and falls back to window.open when opener IPC fails", async () => {
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    try {
      mockIPC((cmd) => {
        if (cmd === "load_hosts") return makeInitialHosts();
        if (cmd === "load_settings") return { theme: "system" };
        if (cmd === "plugin:opener|open_url") {
          throw "opener unavailable";
        }
        return null;
      });

      render(<App />);
      expect(await screen.findByText("localhost")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /^about$/i }));
      const dialog = await screen.findByRole("dialog", {
        name: /solidstack hosts editor/i,
      });
      expect(dialog).toHaveTextContent("SolidStack Hosts Editor");
      expect(dialog).toHaveTextContent("0.1.0");
      expect(dialog).toHaveTextContent("Faisal Indrawan");
      expect(dialog).toHaveTextContent("github.com/isalindrawan");
      expect(dialog).toHaveTextContent(/open source/i);

      fireEvent.click(
        within(dialog).getByRole("button", { name: /github\.com\/isalindrawan/i }),
      );
      await waitFor(() => {
        expect(openSpy).toHaveBeenCalledWith(
          "https://github.com/isalindrawan",
          "_blank",
          "noopener,noreferrer",
        );
      });
    } finally {
      openSpy.mockRestore();
    }
  });
});

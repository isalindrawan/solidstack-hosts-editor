import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { emit } from "@tauri-apps/api/event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type { HostEntry, HostsDocument, LoadedHosts } from "./types";

const SYSTEM_HOSTS_PATH = "C:\\Windows\\System32\\drivers\\etc\\hosts";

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
    });

    const themeSelect = screen.getByLabelText(/theme/i);
    fireEvent.change(themeSelect, { target: { value: "light" } });

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("light");
      expect(savedThemes).toContain("light");
    });

    fireEvent.change(themeSelect, { target: { value: "dark" } });

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("dark");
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

    // Open another file
    fireEvent.click(screen.getByRole("button", { name: /^open$/i }));

    expect(await screen.findByText(CUSTOM_HOSTS_PATH)).toBeInTheDocument();
    expect(screen.getByText("custom.local")).toBeInTheDocument();
    expect(screen.queryByText("localhost")).not.toBeInTheDocument();

    // Edit entry, then Save As
    fireEvent.click(screen.getByRole("button", { name: /toggle custom\.local/i }));
    expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^save as$/i }));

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
    fireEvent.click(screen.getByRole("button", { name: /^open$/i }));
    const cancelDialog = screen.getByRole("dialog", { name: /unsaved changes/i });
    fireEvent.click(within(cancelDialog).getByRole("button", { name: /^cancel$/i }));

    expect(screen.queryByRole("dialog", { name: /unsaved changes/i })).not.toBeInTheDocument();
    expect(openDialogCount).toBe(0);
    expect(screen.getByText("localhost")).toBeInTheDocument();

    // Attempt Open again -> choose Save -> saves then opens new file
    fireEvent.click(screen.getByRole("button", { name: /^open$/i }));
    const saveDialog = screen.getByRole("dialog", { name: /unsaved changes/i });
    fireEvent.click(within(saveDialog).getByRole("button", { name: /^save$/i }));

    expect(await screen.findByText("opened.local")).toBeInTheDocument();
    expect(saveCount).toBe(1);
    expect(openDialogCount).toBe(1);

    // Dirty new file, attempt Open -> choose Discard -> opens without saving
    fireEvent.click(screen.getByRole("button", { name: /toggle opened\.local/i }));
    fireEvent.click(screen.getByRole("button", { name: /^open$/i }));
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

    fireEvent.click(screen.getByRole("button", { name: /restore backup/i }));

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

    const autoFlushCheckbox = screen.getByLabelText(/auto-flush dns on save/i);
    expect(autoFlushCheckbox).toBeChecked();

    // Save with auto-flush enabled -> passes flushDns: true and shows feedback
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => {
      expect(saveFlushFlags).toEqual([true]);
    });
    expect(screen.getByText(/successfully flushed the dns resolver cache/i)).toBeInTheDocument();

    // Disable auto-flush -> persists setting
    fireEvent.click(autoFlushCheckbox);
    expect(autoFlushCheckbox).not.toBeChecked();
    await waitFor(() => {
      expect(savedSettings).toContainEqual({ theme: "system", autoFlushDns: false });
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

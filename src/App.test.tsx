import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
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

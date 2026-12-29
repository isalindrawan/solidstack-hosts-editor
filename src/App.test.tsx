import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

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

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppMenubar } from "./AppMenubar";
import { QuickActionBar } from "./QuickActionBar";

describe("AppMenubar & QuickActionBar", () => {
  const baseProps = {
    fileMeta: {
      path: "C:\\Windows\\System32\\drivers\\etc\\hosts",
      isSystemHosts: true,
    },
    entryCount: 4,
    isDirty: true,
    hasDocument: true,
    loading: false,
    saving: false,
    flushingDns: false,
    loadingDuplicates: false,
    loadingConflicts: false,
    backingUp: false,
    syncingView: false,
    canUndo: true,
    canRedo: false,
    viewMode: "table" as const,
    autoFlushDns: true,
    themePreference: "system" as const,
    onOpen: vi.fn(),
    onSave: vi.fn(),
    onSaveAs: vi.fn(),
    onImport: vi.fn(),
    onExport: vi.fn(),
    onBackupNow: vi.fn(),
    onOpenRestore: vi.fn(),
    onExit: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onOpenAdd: vi.fn(),
    onOpenUrlModal: vi.fn(),
    onRemoveDuplicates: vi.fn(),
    onResolveConflicts: vi.fn(),
    onFlushDns: vi.fn(),
    onAutoFlushChange: vi.fn(),
    onOpenDnsManager: vi.fn(),
    onSwitchToTable: vi.fn(),
    onSwitchToRaw: vi.fn(),
    onThemeChange: vi.fn(),
    onOpenAbout: vi.fn(),
  };

  it("renders all Menubar triggers including About next to View and file metadata badges", () => {
    const onOpenAbout = vi.fn();
    render(<AppMenubar {...baseProps} onOpenAbout={onOpenAbout} />);

    expect(screen.getByText("SolidStack Hosts Editor")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "File" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Entries" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "DNS" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "View" })).toBeInTheDocument();
    const aboutButton = screen.getByRole("button", { name: /^about$/i });
    expect(aboutButton).toBeInTheDocument();
    fireEvent.click(aboutButton);
    expect(onOpenAbout).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText("C:\\Windows\\System32\\drivers\\etc\\hosts"),
    ).toBeInTheDocument();
    expect(screen.getByText("System")).toBeInTheDocument();
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(screen.getByText("4 entries")).toBeInTheDocument();
  });

  it("renders Exit at the bottom of the File menu and invokes onExit", () => {
    const onExit = vi.fn();
    render(<AppMenubar {...baseProps} onExit={onExit} />);

    const fileTrigger = screen.getByRole("menuitem", { name: "File" });
    fireEvent.pointerDown(fileTrigger, { button: 0, ctrlKey: false });
    fireEvent.click(fileTrigger);

    const items = screen.getAllByRole("menuitem");
    const lastItem = items[items.length - 1];
    expect(lastItem).toHaveTextContent("Exit");

    fireEvent.click(lastItem);
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("invokes QuickActionBar callbacks and disables table-only buttons in raw view", () => {
    const onSave = vi.fn();
    const onBackupNow = vi.fn();
    const onImport = vi.fn();
    const onExport = vi.fn();
    const onSwitchToRaw = vi.fn();

    const { rerender } = render(
      <QuickActionBar
        hasDocument
        isDirty
        saving={false}
        backingUp={false}
        flushingDns={false}
        syncingView={false}
        canUndo
        canRedo={false}
        viewMode="table"
        onSave={onSave}
        onBackupNow={onBackupNow}
        onImport={onImport}
        onExport={onExport}
        onOpenAdd={vi.fn()}
        onOpenUrlModal={vi.fn()}
        onFlushDns={vi.fn()}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        onSwitchToTable={vi.fn()}
        onSwitchToRaw={onSwitchToRaw}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^backup$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^import$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^export$/i }));

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onBackupNow).toHaveBeenCalledTimes(1);
    expect(onImport).toHaveBeenCalledTimes(1);
    expect(onExport).toHaveBeenCalledTimes(1);

    rerender(
      <QuickActionBar
        hasDocument
        isDirty={false}
        saving={false}
        backingUp={false}
        flushingDns={false}
        syncingView={false}
        canUndo={false}
        canRedo={false}
        viewMode="raw"
        onSave={onSave}
        onBackupNow={onBackupNow}
        onImport={onImport}
        onExport={onExport}
        onOpenAdd={vi.fn()}
        onOpenUrlModal={vi.fn()}
        onFlushDns={vi.fn()}
        onUndo={vi.fn()}
        onRedo={vi.fn()}
        onSwitchToTable={vi.fn()}
        onSwitchToRaw={onSwitchToRaw}
      />,
    );

    expect(screen.getByRole("button", { name: /add entry/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /add from url/i })).toBeDisabled();
  });
});

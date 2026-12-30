import {
  Archive,
  CopyMinus,
  FileCode2,
  FileDown,
  FileUp,
  FolderOpen,
  GitCompareArrows,
  Globe,
  History,
  LogOut,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  SaveAll,
  Server,
  SunMoon,
  Table2,
  Undo2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Menubar,
  MenubarCheckboxItem,
  MenubarContent,
  MenubarItem,
  MenubarMenu,
  MenubarRadioGroup,
  MenubarRadioItem,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
} from "@/components/ui/menubar";
import type { EditorView, FileMeta } from "@/types/editorState";
import type { ThemePreference } from "@/types/settingsApi";

export interface AppMenubarProps {
  fileMeta: FileMeta | null;
  entryCount: number;
  isDirty: boolean;
  hasDocument: boolean;
  loading: boolean;
  saving: boolean;
  flushingDns: boolean;
  loadingDuplicates: boolean;
  loadingConflicts: boolean;
  backingUp: boolean;
  syncingView: boolean;
  canUndo: boolean;
  canRedo: boolean;
  viewMode: EditorView;
  autoFlushDns: boolean;
  themePreference: ThemePreference;
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onImport: () => void;
  onExport: () => void;
  onBackupNow: () => void;
  onOpenRestore: () => void;
  onExit: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onOpenAdd: () => void;
  onOpenUrlModal: () => void;
  onRemoveDuplicates: () => void;
  onResolveConflicts: () => void;
  onFlushDns: () => void;
  onAutoFlushChange: (next: boolean) => void;
  onOpenDnsManager: () => void;
  onSwitchToTable: () => void;
  onSwitchToRaw: () => void;
  onThemeChange: (theme: ThemePreference) => void;
  onOpenAbout: () => void;
}

export function AppMenubar({
  fileMeta,
  entryCount,
  isDirty,
  hasDocument,
  loading,
  saving,
  flushingDns,
  loadingDuplicates,
  loadingConflicts,
  backingUp,
  syncingView,
  canUndo,
  canRedo,
  viewMode,
  autoFlushDns,
  themePreference,
  onOpen,
  onSave,
  onSaveAs,
  onImport,
  onExport,
  onBackupNow,
  onOpenRestore,
  onExit,
  onUndo,
  onRedo,
  onOpenAdd,
  onOpenUrlModal,
  onRemoveDuplicates,
  onResolveConflicts,
  onFlushDns,
  onAutoFlushChange,
  onOpenDnsManager,
  onSwitchToTable,
  onSwitchToRaw,
  onThemeChange,
  onOpenAbout,
}: AppMenubarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-2">
      <div className="flex items-center gap-3">
        <span className="text-sm font-semibold tracking-tight">
          SolidStack Hosts Editor
        </span>
        <Menubar>
          <MenubarMenu>
            <MenubarTrigger>File</MenubarTrigger>
            <MenubarContent>
              <MenubarItem onSelect={onOpen} disabled={loading || saving}>
                <FolderOpen className="h-4 w-4" />
                <span>Open...</span>
                <MenubarShortcut>Ctrl+O</MenubarShortcut>
              </MenubarItem>
              <MenubarItem
                onSelect={onSave}
                disabled={!hasDocument || !fileMeta || saving}
              >
                <Save className="h-4 w-4" />
                <span>Save</span>
                <MenubarShortcut>Ctrl+S</MenubarShortcut>
              </MenubarItem>
              <MenubarItem
                onSelect={onSaveAs}
                disabled={!hasDocument || !fileMeta || saving}
              >
                <SaveAll className="h-4 w-4" />
                <span>Save As...</span>
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem
                onSelect={onImport}
                disabled={!hasDocument || !fileMeta || saving}
              >
                <FileDown className="h-4 w-4" />
                <span>Import...</span>
              </MenubarItem>
              <MenubarItem
                onSelect={onExport}
                disabled={!hasDocument || !fileMeta || saving}
              >
                <FileUp className="h-4 w-4" />
                <span>Export...</span>
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem
                onSelect={onBackupNow}
                disabled={!hasDocument || !fileMeta || saving || backingUp}
              >
                <Archive className="h-4 w-4" />
                <span>Backup Now</span>
              </MenubarItem>
              <MenubarItem
                onSelect={onOpenRestore}
                disabled={!hasDocument || saving}
              >
                <History className="h-4 w-4" />
                <span>Restore Backup...</span>
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem onSelect={onExit} disabled={saving}>
                <LogOut className="h-4 w-4" />
                <span>Exit</span>
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger>Edit</MenubarTrigger>
            <MenubarContent>
              <MenubarItem onSelect={onUndo} disabled={!canUndo}>
                <Undo2 className="h-4 w-4" />
                <span>Undo</span>
                <MenubarShortcut>Ctrl+Z</MenubarShortcut>
              </MenubarItem>
              <MenubarItem onSelect={onRedo} disabled={!canRedo}>
                <Redo2 className="h-4 w-4" />
                <span>Redo</span>
                <MenubarShortcut>Ctrl+Y</MenubarShortcut>
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger>Entries</MenubarTrigger>
            <MenubarContent>
              <MenubarItem
                onSelect={onOpenAdd}
                disabled={!hasDocument || viewMode === "raw"}
              >
                <Plus className="h-4 w-4" />
                <span>Add Entry...</span>
              </MenubarItem>
              <MenubarItem
                onSelect={onOpenUrlModal}
                disabled={!hasDocument || viewMode === "raw"}
              >
                <Globe className="h-4 w-4" />
                <span>Add from URL...</span>
              </MenubarItem>
              <MenubarSeparator />
              <MenubarItem
                onSelect={onRemoveDuplicates}
                disabled={
                  !hasDocument ||
                  loadingDuplicates ||
                  saving ||
                  viewMode === "raw"
                }
              >
                <CopyMinus className="h-4 w-4" />
                <span>Remove Duplicates...</span>
              </MenubarItem>
              <MenubarItem
                onSelect={onResolveConflicts}
                disabled={
                  !hasDocument ||
                  loadingConflicts ||
                  saving ||
                  viewMode === "raw"
                }
              >
                <GitCompareArrows className="h-4 w-4" />
                <span>Resolve Conflicts...</span>
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger>DNS</MenubarTrigger>
            <MenubarContent>
              <MenubarItem
                onSelect={onFlushDns}
                disabled={!hasDocument || flushingDns}
              >
                <RefreshCw className="h-4 w-4" />
                <span>Flush DNS</span>
              </MenubarItem>
              <MenubarCheckboxItem
                checked={autoFlushDns}
                onCheckedChange={(checked) =>
                  onAutoFlushChange(Boolean(checked))
                }
              >
                Auto-flush DNS on Save
              </MenubarCheckboxItem>
              <MenubarSeparator />
              <MenubarItem onSelect={onOpenDnsManager}>
                <Server className="h-4 w-4" />
                <span>DNS Servers...</span>
              </MenubarItem>
            </MenubarContent>
          </MenubarMenu>

          <MenubarMenu>
            <MenubarTrigger>View</MenubarTrigger>
            <MenubarContent>
              <MenubarRadioGroup
                value={viewMode}
                onValueChange={(value) => {
                  if (value === "table") onSwitchToTable();
                  if (value === "raw") onSwitchToRaw();
                }}
              >
                <MenubarRadioItem
                  value="table"
                  disabled={!hasDocument || syncingView || saving}
                >
                  <Table2 className="mr-2 h-4 w-4" />
                  <span>Table View</span>
                </MenubarRadioItem>
                <MenubarRadioItem
                  value="raw"
                  disabled={!hasDocument || syncingView || saving}
                >
                  <FileCode2 className="mr-2 h-4 w-4" />
                  <span>Text View</span>
                </MenubarRadioItem>
              </MenubarRadioGroup>
              <MenubarSeparator />
              <MenubarSub>
                <MenubarSubTrigger>
                  <SunMoon className="h-4 w-4" />
                  <span>Theme</span>
                </MenubarSubTrigger>
                <MenubarSubContent>
                  <MenubarRadioGroup
                    value={themePreference}
                    onValueChange={(v) =>
                      onThemeChange(v as ThemePreference)
                    }
                  >
                    <MenubarRadioItem value="system">System</MenubarRadioItem>
                    <MenubarRadioItem value="light">Light</MenubarRadioItem>
                    <MenubarRadioItem value="dark">Dark</MenubarRadioItem>
                  </MenubarRadioGroup>
                </MenubarSubContent>
              </MenubarSub>
            </MenubarContent>
          </MenubarMenu>
        </Menubar>
        <button
          type="button"
          onClick={onOpenAbout}
          className="flex h-9 cursor-pointer select-none items-center rounded-md border bg-background px-3 text-sm font-medium shadow-xs outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          About
        </button>
      </div>

      {fileMeta && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className="max-w-[340px] truncate font-mono text-muted-foreground"
            title={fileMeta.path}
          >
            {fileMeta.path}
          </span>
          {fileMeta.isSystemHosts && <Badge variant="secondary">System</Badge>}
          {isDirty && (
            <Badge variant="warning" role="status">
              Unsaved changes
            </Badge>
          )}
          <Badge variant="outline">
            {entryCount} {entryCount === 1 ? "entry" : "entries"}
          </Badge>
        </div>
      )}
    </div>
  );
}

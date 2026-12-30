import {
  Archive,
  FileCode2,
  FileDown,
  FileUp,
  Globe,
  Plus,
  Redo2,
  RefreshCw,
  Save,
  Table2,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { EditorView } from "@/types/editorState";

export interface QuickActionBarProps {
  hasDocument: boolean;
  isDirty: boolean;
  saving: boolean;
  backingUp: boolean;
  flushingDns: boolean;
  syncingView: boolean;
  canUndo: boolean;
  canRedo: boolean;
  viewMode: EditorView;
  onSave: () => void;
  onBackupNow: () => void;
  onImport: () => void;
  onExport: () => void;
  onOpenAdd: () => void;
  onOpenUrlModal: () => void;
  onFlushDns: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSwitchToTable: () => void;
  onSwitchToRaw: () => void;
}

export function QuickActionBar({
  hasDocument,
  isDirty,
  saving,
  backingUp,
  flushingDns,
  syncingView,
  canUndo,
  canRedo,
  viewMode,
  onSave,
  onBackupNow,
  onImport,
  onExport,
  onOpenAdd,
  onOpenUrlModal,
  onFlushDns,
  onUndo,
  onRedo,
  onSwitchToTable,
  onSwitchToRaw,
}: QuickActionBarProps) {
  if (!hasDocument) return null;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/30 px-4 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          size="sm"
          variant={isDirty ? "default" : "outline"}
          onClick={onSave}
          disabled={saving}
          title="Save (Ctrl+S)"
        >
          <Save className="h-3.5 w-3.5" />
          <span>Save</span>
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onBackupNow}
          disabled={saving || backingUp}
          title="Create manual backup now"
        >
          <Archive className="h-3.5 w-3.5" />
          <span>Backup</span>
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onImport}
          disabled={saving}
          title="Import hosts file"
        >
          <FileDown className="h-3.5 w-3.5" />
          <span>Import</span>
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onExport}
          disabled={saving}
          title="Export hosts file"
        >
          <FileUp className="h-3.5 w-3.5" />
          <span>Export</span>
        </Button>

        <Separator orientation="vertical" className="mx-1 h-5" />

        <Button
          size="sm"
          variant="default"
          onClick={onOpenAdd}
          disabled={viewMode === "raw"}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Entry</span>
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onOpenUrlModal}
          disabled={viewMode === "raw"}
        >
          <Globe className="h-3.5 w-3.5" />
          <span>Add from URL</span>
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onFlushDns}
          disabled={flushingDns}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span>Flush DNS</span>
        </Button>

        <Separator orientation="vertical" className="mx-1 h-5" />

        <Button
          size="sm"
          variant="outline"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
        >
          <Undo2 className="h-3.5 w-3.5" />
          <span>Undo</span>
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo (Ctrl+Y)"
        >
          <Redo2 className="h-3.5 w-3.5" />
          <span>Redo</span>
        </Button>
      </div>

      <Tabs
        value={viewMode}
        onValueChange={(value) => {
          if (value === "table") onSwitchToTable();
          if (value === "raw") onSwitchToRaw();
        }}
      >
        <TabsList aria-label="Editor view">
          <TabsTrigger value="table" disabled={syncingView || saving}>
            <Table2 className="h-3.5 w-3.5" />
            <span>Table View</span>
          </TabsTrigger>
          <TabsTrigger value="raw" disabled={syncingView || saving}>
            <FileCode2 className="h-3.5 w-3.5" />
            <span>Text View</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  );
}

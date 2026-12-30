import { useEffect, useRef } from "react";
import { isEditableTarget } from "@/helpers/hostsDocument";

export interface UseAppShortcutsOptions {
  isBlocked: boolean;
  onSave: () => void;
  onOpen: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

/** Register global Ctrl/Cmd keyboard shortcuts (Save, Open, Undo, Redo) once on mount using latest handlers via ref. */
export function useAppShortcuts(options: UseAppShortcutsOptions): void {
  const latestRef = useRef(options);
  latestRef.current = options;

  useEffect(() => {
    /** Dispatch matching keyboard shortcuts while honoring modal blocks and editable targets. */
    function onKeyDown(e: globalThis.KeyboardEvent) {
      const { isBlocked, onSave, onOpen, onUndo, onRedo } = latestRef.current;
      if (isBlocked) {
        return;
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === "s" && !e.shiftKey) {
        e.preventDefault();
        onSave();
        return;
      }
      if (key === "o" && !e.shiftKey) {
        e.preventDefault();
        onOpen();
        return;
      }

      if (isEditableTarget(e.target)) return;
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        onUndo();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        onRedo();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

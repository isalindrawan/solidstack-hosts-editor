import { useCallback, useRef, useState } from "react";
import { extractErrorMessage } from "@/helpers/errorUtils";
import {
  createBackup,
  listBackups,
  readBackup,
  restoreBackup,
} from "@/services/backupService";
import type { BackupContent, BackupEntry } from "@/types/backupApi";
import type {
  FeedbackBanner,
  FileMeta,
  PendingUnsavedAction,
} from "@/types/editorState";
import type { LoadedHosts } from "@/types/hostsApi";

export interface UseBackupRestoreOptions {
  fileMeta: FileMeta | null;
  saving: boolean;
  isDirty: boolean;
  onRequireUnsavedAction: (action: PendingUnsavedAction) => void;
  onRestoredHosts: (restored: LoadedHosts) => void;
  onStatusNotice: (notice: FeedbackBanner) => void;
}

export interface UseBackupRestoreResult {
  backingUp: boolean;
  isRestoreOpen: boolean;
  backups: BackupEntry[];
  loadingBackups: boolean;
  selectedBackupId: string | null;
  backupPreview: BackupContent | null;
  loadingPreview: boolean;
  restoringBackup: boolean;
  restoreError: string | null;
  performOpenRestore: () => Promise<void>;
  handleManualBackupClick: () => Promise<void>;
  handleOpenRestore: () => void;
  handleCloseRestore: () => void;
  loadBackupPreview: (backupId: string) => Promise<void>;
  handleConfirmRestore: () => Promise<void>;
}

/** Manage manual hosts backups, backup list/preview loading with stale-request guarding, and restore execution. */
export function useBackupRestore({
  fileMeta,
  saving,
  isDirty,
  onRequireUnsavedAction,
  onRestoredHosts,
  onStatusNotice,
}: UseBackupRestoreOptions): UseBackupRestoreResult {
  const [backingUp, setBackingUp] = useState(false);
  const [isRestoreOpen, setIsRestoreOpen] = useState(false);
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [selectedBackupId, setSelectedBackupId] = useState<string | null>(null);
  const [backupPreview, setBackupPreview] = useState<BackupContent | null>(
    null,
  );
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const backupPreviewReqIdRef = useRef(0);

  /** Create a manual backup snapshot of the currently loaded hosts file. */
  const handleManualBackupClick = useCallback(async () => {
    if (!fileMeta || backingUp || saving) return;
    setBackingUp(true);
    try {
      const backup = await createBackup(fileMeta.path);
      onStatusNotice({
        kind: "success",
        message: `Backup created: ${backup.id}`,
      });
    } catch (err) {
      onStatusNotice({
        kind: "error",
        message: extractErrorMessage(err),
      });
    } finally {
      setBackingUp(false);
    }
  }, [backingUp, fileMeta, onStatusNotice, saving]);

  /** Fetch preview content for a selected backup while ignoring stale responses from superseded selections. */
  const loadBackupPreview = useCallback(async (backupId: string) => {
    const reqId = ++backupPreviewReqIdRef.current;
    setSelectedBackupId(backupId);
    setLoadingPreview(true);
    setRestoreError(null);
    try {
      const content = await readBackup(backupId);
      if (backupPreviewReqIdRef.current !== reqId) return;
      setBackupPreview(content);
    } catch (err) {
      if (backupPreviewReqIdRef.current !== reqId) return;
      setBackupPreview(null);
      setRestoreError(extractErrorMessage(err));
    } finally {
      if (backupPreviewReqIdRef.current === reqId) {
        setLoadingPreview(false);
      }
    }
  }, []);

  /** Open the restore dialog, list available backups, and preload the newest backup preview. */
  const performOpenRestore = useCallback(async () => {
    backupPreviewReqIdRef.current += 1;
    setIsRestoreOpen(true);
    setLoadingBackups(true);
    setRestoreError(null);
    setBackupPreview(null);
    setSelectedBackupId(null);
    try {
      const list = await listBackups();
      setBackups(list);
      setLoadingBackups(false);
      if (list.length > 0) {
        void loadBackupPreview(list[0].id);
      }
    } catch (err) {
      setBackups([]);
      setRestoreError(extractErrorMessage(err));
      setLoadingBackups(false);
    }
  }, [loadBackupPreview]);

  /** Prompt for unsaved changes when dirty before opening the restore backup dialog. */
  const handleOpenRestore = useCallback(() => {
    if (isDirty) {
      onRequireUnsavedAction("restore");
      return;
    }
    void performOpenRestore();
  }, [isDirty, onRequireUnsavedAction, performOpenRestore]);

  /** Close the restore dialog and invalidate any in-flight preview requests. */
  function handleCloseRestore() {
    if (restoringBackup) return;
    backupPreviewReqIdRef.current += 1;
    setIsRestoreOpen(false);
    setRestoreError(null);
  }

  /** Restore the selected backup snapshot, reload hosts state, and surface the restore/flush status. */
  async function handleConfirmRestore() {
    if (!selectedBackupId || restoringBackup) return;
    setRestoringBackup(true);
    setRestoreError(null);
    try {
      const restored = await restoreBackup(selectedBackupId);
      onRestoredHosts(restored);
      setIsRestoreOpen(false);
      if (restored.flushResult) {
        onStatusNotice({
          kind: restored.flushResult.success ? "success" : "error",
          message: `Backup restored. ${restored.flushResult.message}`,
        });
      } else {
        onStatusNotice({
          kind: "success",
          message: `Backup ${restored.backupId} restored.`,
        });
      }
    } catch (err) {
      setRestoreError(extractErrorMessage(err));
    } finally {
      setRestoringBackup(false);
    }
  }

  return {
    backingUp,
    isRestoreOpen,
    backups,
    loadingBackups,
    selectedBackupId,
    backupPreview,
    loadingPreview,
    restoringBackup,
    restoreError,
    performOpenRestore,
    handleManualBackupClick,
    handleOpenRestore,
    handleCloseRestore,
    loadBackupPreview,
    handleConfirmRestore,
  };
}

import { useCallback, useState } from "react";
import { extractErrorMessage } from "@/helpers/errorUtils";
import {
  previewConflicts,
  previewDuplicates,
  resolveConflicts,
} from "@/services/hostsService";
import type { FeedbackBanner } from "@/types/editorState";
import type {
  ConflictResolutionChoice,
  ConflictsPreview,
  DuplicatesPreview,
  HostsDocument,
} from "@/types/hostsApi";

export interface UseHostsCleanupOptions {
  currentDocument: HostsDocument | null;
  onBeforeCleanup: () => void;
  onCommitDocument: (next: HostsDocument) => void;
  onError: (message: string) => void;
  onStatusNotice: (notice: FeedbackBanner) => void;
}

export interface UseHostsCleanupResult {
  duplicatesPreview: DuplicatesPreview | null;
  loadingDuplicates: boolean;
  conflictsPreview: ConflictsPreview | null;
  loadingConflicts: boolean;
  cleanupNotice: string | null;
  clearCleanupState: () => void;
  dismissCleanupNotice: () => void;
  handleRemoveDuplicatesClick: () => Promise<void>;
  handleConfirmDuplicates: () => void;
  closeDuplicatesPreview: () => void;
  handleResolveConflictsClick: () => Promise<void>;
  handleConfirmResolveConflicts: (
    choices: ConflictResolutionChoice[],
  ) => Promise<void>;
  closeConflictsPreview: () => void;
}

/** Manage duplicate-removal and IP-conflict resolution previews, confirmations, and status notices. */
export function useHostsCleanup({
  currentDocument,
  onBeforeCleanup,
  onCommitDocument,
  onError,
  onStatusNotice,
}: UseHostsCleanupOptions): UseHostsCleanupResult {
  const [duplicatesPreview, setDuplicatesPreview] =
    useState<DuplicatesPreview | null>(null);
  const [loadingDuplicates, setLoadingDuplicates] = useState(false);
  const [conflictsPreview, setConflictsPreview] =
    useState<ConflictsPreview | null>(null);
  const [loadingConflicts, setLoadingConflicts] = useState(false);
  const [cleanupNotice, setCleanupNotice] = useState<string | null>(null);

  /** Reset all active cleanup previews and notices when a new document is loaded. */
  const clearCleanupState = useCallback(() => {
    setDuplicatesPreview(null);
    setConflictsPreview(null);
    setCleanupNotice(null);
  }, []);

  /** Dismiss the active cleanup info notice. */
  const dismissCleanupNotice = useCallback(() => {
    setCleanupNotice(null);
  }, []);

  /** Close the duplicates preview dialog without committing changes. */
  const closeDuplicatesPreview = useCallback(() => {
    setDuplicatesPreview(null);
  }, []);

  /** Close the conflicts resolution dialog without committing changes. */
  const closeConflictsPreview = useCallback(() => {
    setConflictsPreview(null);
  }, []);

  /** Request a duplicate-removal preview from the backend or display a notice when none exist. */
  async function handleRemoveDuplicatesClick() {
    if (!currentDocument || loadingDuplicates) return;
    onBeforeCleanup();
    setCleanupNotice(null);
    setLoadingDuplicates(true);
    try {
      const preview = await previewDuplicates(currentDocument);
      if (preview.totalRemoved === 0) {
        setCleanupNotice("No exact duplicates found.");
      } else {
        setDuplicatesPreview(preview);
      }
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setLoadingDuplicates(false);
    }
  }

  /** Commit the deduplicated document and close the duplicates preview dialog. */
  function handleConfirmDuplicates() {
    if (!duplicatesPreview) return;
    onCommitDocument(duplicatesPreview.document);
    setDuplicatesPreview(null);
  }

  /** Request an IP-conflict preview from the backend or display a notice when none exist. */
  async function handleResolveConflictsClick() {
    if (!currentDocument || loadingConflicts) return;
    onBeforeCleanup();
    setCleanupNotice(null);
    setLoadingConflicts(true);
    try {
      const preview = await previewConflicts(currentDocument);
      if (preview.groups.length === 0) {
        setCleanupNotice("No IP conflicts found.");
      } else {
        setConflictsPreview(preview);
      }
    } catch (err) {
      onError(extractErrorMessage(err));
    } finally {
      setLoadingConflicts(false);
    }
  }

  /** Apply user conflict resolution choices, commit the resulting document, and report removed count. */
  async function handleConfirmResolveConflicts(
    choices: ConflictResolutionChoice[],
  ) {
    if (!currentDocument) return;
    try {
      const result = await resolveConflicts(currentDocument, choices);
      onCommitDocument(result.document);
      setConflictsPreview(null);
      onStatusNotice({
        kind: "success",
        message: `Resolved conflicts (removed ${result.removedCount} ${result.removedCount === 1 ? "entry" : "entries"}).`,
      });
    } catch (err) {
      onError(extractErrorMessage(err));
    }
  }

  return {
    duplicatesPreview,
    loadingDuplicates,
    conflictsPreview,
    loadingConflicts,
    cleanupNotice,
    clearCleanupState,
    dismissCleanupNotice,
    handleRemoveDuplicatesClick,
    handleConfirmDuplicates,
    closeDuplicatesPreview,
    handleResolveConflictsClick,
    handleConfirmResolveConflicts,
    closeConflictsPreview,
  };
}

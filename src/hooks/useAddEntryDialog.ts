import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { extractErrorMessage } from "@/helpers/errorUtils";
import { upsertHostEntry } from "@/services/hostsService";
import type { HostsDocument } from "@/types/hostsApi";

export interface UseAddEntryDialogOptions {
  currentDocument: HostsDocument | null;
  onBeforeOpen: () => void;
  onCommitDocument: (next: HostsDocument) => void;
}

export interface UseAddEntryDialogResult {
  isAddOpen: boolean;
  addIp: string;
  setAddIp: Dispatch<SetStateAction<string>>;
  addHostname: string;
  setAddHostname: Dispatch<SetStateAction<string>>;
  addComment: string;
  setAddComment: Dispatch<SetStateAction<string>>;
  addError: string | null;
  submittingAdd: boolean;
  handleOpenAdd: () => void;
  handleCloseAdd: () => void;
  handleAddSubmit: (e: FormEvent) => Promise<void>;
}

/** Manage Add Entry dialog form state, validation, and backend upsert submission. */
export function useAddEntryDialog({
  currentDocument,
  onBeforeOpen,
  onCommitDocument,
}: UseAddEntryDialogOptions): UseAddEntryDialogResult {
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addIp, setAddIp] = useState("");
  const [addHostname, setAddHostname] = useState("");
  const [addComment, setAddComment] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [submittingAdd, setSubmittingAdd] = useState(false);

  /** Reset Add Entry fields, notify caller to cancel inline edits, and open the dialog. */
  function handleOpenAdd() {
    onBeforeOpen();
    setAddIp("");
    setAddHostname("");
    setAddComment("");
    setAddError(null);
    setIsAddOpen(true);
  }

  /** Close the Add Entry dialog and clear any form error. */
  function handleCloseAdd() {
    setIsAddOpen(false);
    setAddError(null);
  }

  /** Validate inputs, upsert the entry via hostsService, and commit the updated document. */
  async function handleAddSubmit(e: FormEvent) {
    e.preventDefault();
    if (!currentDocument || submittingAdd) return;

    const trimmedIp = addIp.trim();
    const trimmedHostname = addHostname.trim();
    if (!trimmedIp || !trimmedHostname) {
      setAddError("IP address and hostname are required.");
      return;
    }

    setSubmittingAdd(true);
    setAddError(null);
    try {
      const result = await upsertHostEntry(
        currentDocument,
        trimmedIp,
        trimmedHostname,
        addComment.trim() || null,
      );
      onCommitDocument(result.document);
      setIsAddOpen(false);
    } catch (err) {
      setAddError(extractErrorMessage(err));
    } finally {
      setSubmittingAdd(false);
    }
  }

  return {
    isAddOpen,
    addIp,
    setAddIp,
    addHostname,
    setAddHostname,
    addComment,
    setAddComment,
    addError,
    submittingAdd,
    handleOpenAdd,
    handleCloseAdd,
    handleAddSubmit,
  };
}

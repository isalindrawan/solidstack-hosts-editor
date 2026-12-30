import { useEffect, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { AppMenubar } from "@/components/AppMenubar";
import { QuickActionBar } from "@/components/QuickActionBar";
import { HostsCodeEditor } from "@/components/HostsCodeEditor";
import { HostsTable } from "@/components/HostsTable";
import { AddEntryDialog } from "@/components/dialogs/AddEntryDialog";
import { AddFromUrlDialog } from "@/components/dialogs/AddFromUrlDialog";
import { IpPickerDialog } from "@/components/dialogs/IpPickerDialog";
import { RemoveDuplicatesDialog } from "@/components/dialogs/RemoveDuplicatesDialog";
import { ResolveConflictsDialog } from "@/components/dialogs/ResolveConflictsDialog";
import { ImportHostsDialog } from "@/components/dialogs/ImportHostsDialog";
import { AboutDialog } from "@/components/dialogs/AboutDialog";
import { RestoreBackupDialog } from "@/components/dialogs/RestoreBackupDialog";
import { UnsavedChangesDialog } from "@/components/dialogs/UnsavedChangesDialog";
import { DnsServersDialog } from "@/components/dialogs/DnsServersDialog";
import { extractErrorMessage } from "@/helpers/errorUtils";
import { listDnsPresets } from "@/services/dnsService";
import { loadHosts } from "@/services/hostsService";
import { loadSettings } from "@/services/settingsService";
import { useAppSettings } from "@/hooks/useAppSettings";
import { useAppShortcuts } from "@/hooks/useAppShortcuts";
import { useBackupRestore } from "@/hooks/useBackupRestore";
import { useDnsLookup } from "@/hooks/useDnsLookup";
import { useHostsCleanup } from "@/hooks/useHostsCleanup";
import {
  useHostsDocument,
  type BeforeEditMutationOptions,
} from "@/hooks/useHostsDocument";
import { useTableSelection } from "@/hooks/useTableSelection";
import { PAGE_SIZE } from "@/constants/editor";
import type { FeedbackBanner } from "@/types/editorState";

function App() {
  const [statusNotice, setStatusNotice] = useState<FeedbackBanner | null>(null);
  const [isDnsManagerOpen, setIsDnsManagerOpen] = useState(false);
  const [isAboutOpen, setIsAboutOpen] = useState(false);

  const {
    themePreference,
    resolvedTheme,
    autoFlushDns,
    flushingDns,
    builtinDnsServers,
    customDnsServers,
    selectedDnsServer,
    dohServers,
    udpServers,
    hydrateSettings,
    handleThemeChange,
    handleAutoFlushChange,
    handleDnsServerChange,
    handleSaveCustomDnsServers,
    handleFlushDns,
  } = useAppSettings({ onStatusNotice: setStatusNotice });

  const resetDependentStateRef = useRef<() => void>(() => {});
  const dismissCleanupNoticeRef = useRef<() => void>(() => {});
  const runRestoreActionRef = useRef<() => Promise<void>>(async () => {});
  const beforeEditMutationRef = useRef<
    (options?: BeforeEditMutationOptions) => void
  >(() => {});

  const {
    fileMeta,
    history,
    loading,
    setLoading,
    error,
    setError,
    saving,
    validationErrors,
    saveError,
    setSaveError,
    pendingUnsavedAction,
    setPendingUnsavedAction,
    importPreview,
    setImportPreview,
    viewMode,
    rawText,
    setRawText,
    rawSyntaxErrors,
    setRawSyntaxErrors,
    syncingView,
    isDirty,
    canUndo,
    canRedo,
    applyLoadedHosts,
    commitDocument,
    handleSwitchToRaw,
    handleSwitchToTable,
    handleUndo,
    handleRedo,
    handleSaveClick,
    handleOpenClick,
    handleSaveAsClick,
    handleExportClick,
    handleImportClick,
    handleConfirmImportMerge,
    handleConfirmImportReplace,
    handleUnsavedCancel,
    handleUnsavedDiscard,
    handleUnsavedSave,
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
  } = useHostsDocument({
    autoFlushDns,
    onStatusNotice: setStatusNotice,
    onResetDependentState: () => resetDependentStateRef.current(),
    onAfterCommit: () => dismissCleanupNoticeRef.current(),
    onRunRestoreAction: () => runRestoreActionRef.current(),
    onBeforeEditMutation: (options) => beforeEditMutationRef.current(options),
  });

  const currentDocument = history?.present ?? null;

  const {
    entries,
    issueFlagsByEntryId,
    filterCounts,
    visibleEntries,
    pagedEntries,
    totalPages,
    safePage,
    searchQuery,
    activeFilter,
    sortState,
    activeSelectedIds,
    allVisibleSelected,
    someVisibleSelected,
    editDraft,
    setEditDraft,
    errorsByEntryId,
    resetTableState,
    handleSearchChange,
    handleFilterChange,
    handleSortChange,
    setCurrentPage,
    handleToggleRowSelect,
    handleToggleSelectAllVisible,
    clearSelection,
    handleBulkSetEnabled,
    handleBulkDelete,
    handleToggleEntry,
    handleDeleteEntry,
    handleStartEdit,
    handleSaveEdit,
  } = useTableSelection({
    currentDocument,
    validationErrors,
    onCommitDocument: commitDocument,
  });

  const {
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
  } = useHostsCleanup({
    currentDocument,
    onBeforeCleanup: () => setEditDraft(null),
    onCommitDocument: commitDocument,
    onError: setSaveError,
    onStatusNotice: setStatusNotice,
  });

  const {
    lookupMetaByEntryId,
    clearLookupMeta,
    feedbackBanner,
    dismissFeedbackBanner,
    isUrlModalOpen,
    urlModalMode,
    setUrlModalMode,
    urlInput,
    setUrlInput,
    urlLookupLoading,
    bulkApplying,
    urlLookupError,
    ipPicker,
    closeIpPicker,
    relookupEntryId,
    handleOpenUrlModal,
    handleCloseUrlModal,
    handleApplyBulkEntries,
    handleUrlLookupSubmit,
    handlePickIp,
    handleRelookupRow,
  } = useDnsLookup({
    currentDocument,
    selectedDnsServer,
    onCommitDocument: commitDocument,
    onBeforeOpenUrlModal: () => setEditDraft(null),
  });

  const {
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
  } = useBackupRestore({
    fileMeta,
    saving,
    isDirty,
    onRequireUnsavedAction: setPendingUnsavedAction,
    onRestoredHosts: applyLoadedHosts,
    onStatusNotice: setStatusNotice,
  });

  resetDependentStateRef.current = () => {
    resetTableState();
    clearCleanupState();
    clearLookupMeta();
    dismissFeedbackBanner();
  };
  dismissCleanupNoticeRef.current = dismissCleanupNotice;
  runRestoreActionRef.current = performOpenRestore;
  beforeEditMutationRef.current = (options) => {
    setEditDraft(null);
    if (options?.clearSelection) {
      clearSelection();
    }
  };

  useEffect(() => {
    let active = true;

    async function initialize() {
      const [hostsResult, settingsResult, presetsResult] =
        await Promise.allSettled([
          loadHosts(),
          loadSettings(),
          listDnsPresets(),
        ]);

      if (!active) return;

      hydrateSettings(
        settingsResult.status === "fulfilled" ? settingsResult.value : null,
        presetsResult.status === "fulfilled" ? presetsResult.value : null,
      );

      if (hostsResult.status === "fulfilled") {
        applyLoadedHosts(hostsResult.value);
      } else {
        setError(extractErrorMessage(hostsResult.reason));
      }

      setLoading(false);
    }

    initialize();
    return () => {
      active = false;
    };
  }, [applyLoadedHosts, hydrateSettings, setError, setLoading]);

  useAppShortcuts({
    isBlocked:
      isAddOpen ||
      isRestoreOpen ||
      isUrlModalOpen ||
      isDnsManagerOpen ||
      ipPicker !== null ||
      pendingUnsavedAction !== null ||
      duplicatesPreview !== null ||
      conflictsPreview !== null ||
      importPreview !== null ||
      isAboutOpen,
    onSave: handleSaveClick,
    onOpen: handleOpenClick,
    onUndo: handleUndo,
    onRedo: handleRedo,
  });

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 bg-background">
        <AppMenubar
          fileMeta={fileMeta}
          entryCount={entries.length}
          isDirty={isDirty}
          hasDocument={Boolean(history)}
          loading={loading}
          saving={saving}
          flushingDns={flushingDns}
          loadingDuplicates={loadingDuplicates}
          loadingConflicts={loadingConflicts}
          backingUp={backingUp}
          syncingView={syncingView}
          canUndo={canUndo}
          canRedo={canRedo}
          viewMode={viewMode}
          autoFlushDns={autoFlushDns}
          themePreference={themePreference}
          onOpen={handleOpenClick}
          onSave={handleSaveClick}
          onSaveAs={() => void handleSaveAsClick()}
          onImport={() => void handleImportClick()}
          onExport={() => void handleExportClick()}
          onBackupNow={() => void handleManualBackupClick()}
          onOpenRestore={handleOpenRestore}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onOpenAdd={handleOpenAdd}
          onOpenUrlModal={handleOpenUrlModal}
          onRemoveDuplicates={() => void handleRemoveDuplicatesClick()}
          onResolveConflicts={() => void handleResolveConflictsClick()}
          onFlushDns={() => void handleFlushDns()}
          onAutoFlushChange={(next) => void handleAutoFlushChange(next)}
          onOpenDnsManager={() => setIsDnsManagerOpen(true)}
          onSwitchToTable={() => void handleSwitchToTable()}
          onSwitchToRaw={() => void handleSwitchToRaw()}
          onThemeChange={(t) => void handleThemeChange(t)}
          onOpenAbout={() => setIsAboutOpen(true)}
        />
        <QuickActionBar
          hasDocument={Boolean(history && fileMeta)}
          isDirty={isDirty}
          saving={saving}
          backingUp={backingUp}
          flushingDns={flushingDns}
          syncingView={syncingView}
          canUndo={canUndo}
          canRedo={canRedo}
          viewMode={viewMode}
          onSave={handleSaveClick}
          onBackupNow={() => void handleManualBackupClick()}
          onImport={() => void handleImportClick()}
          onExport={() => void handleExportClick()}
          onOpenAdd={handleOpenAdd}
          onOpenUrlModal={handleOpenUrlModal}
          onFlushDns={() => void handleFlushDns()}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onSwitchToTable={() => void handleSwitchToTable()}
          onSwitchToRaw={() => void handleSwitchToRaw()}
        />
      </header>

      <main className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-3 p-4">
        {loading && (
          <div
            className="rounded-lg border bg-card p-6 text-center text-sm text-muted-foreground"
            role="status"
          >
            Loading hosts file...
          </div>
        )}

        {!loading && error && (
          <Alert variant="destructive" role="alert">
            <div>
              <AlertTitle>Unable to load hosts file</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </div>
          </Alert>
        )}

        {!loading && !error && feedbackBanner && (
          <Alert
            variant={
              feedbackBanner.kind === "error" ? "destructive" : "success"
            }
            role={feedbackBanner.kind === "error" ? "alert" : "status"}
          >
            <AlertDescription>{feedbackBanner.message}</AlertDescription>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={dismissFeedbackBanner}
            >
              Dismiss
            </Button>
          </Alert>
        )}

        {!loading && !error && statusNotice && (
          <Alert
            variant={statusNotice.kind === "error" ? "destructive" : "success"}
            role={statusNotice.kind === "error" ? "alert" : "status"}
          >
            <AlertDescription>{statusNotice.message}</AlertDescription>
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-label="Dismiss notification"
              onClick={() => setStatusNotice(null)}
            >
              Dismiss
            </Button>
          </Alert>
        )}

        {!loading &&
          !error &&
          (validationErrors.length > 0 ||
            rawSyntaxErrors.length > 0 ||
            saveError) && (
            <Alert variant="destructive" role="alert">
              <div className="space-y-1">
                {rawSyntaxErrors.length > 0 ? (
                  <>
                    <AlertTitle>
                      Raw text syntax error: fix {rawSyntaxErrors.length}{" "}
                      malformed{" "}
                      {rawSyntaxErrors.length === 1 ? "line" : "lines"}
                    </AlertTitle>
                    <AlertDescription>
                      <ul className="list-disc pl-4 text-xs">
                        {rawSyntaxErrors.map((err, index) => (
                          <li key={`raw-${err.line}-${index}`}>
                            Line {err.line}: {err.message}
                          </li>
                        ))}
                      </ul>
                    </AlertDescription>
                  </>
                ) : validationErrors.length > 0 ? (
                  <>
                    <AlertTitle>
                      Save blocked: fix {validationErrors.length} validation{" "}
                      {validationErrors.length === 1 ? "error" : "errors"}
                    </AlertTitle>
                    <AlertDescription>
                      <ul className="list-disc pl-4 text-xs">
                        {validationErrors.map((err, index) => (
                          <li key={`${err.entryId}-${err.field}-${index}`}>
                            {err.message}
                          </li>
                        ))}
                      </ul>
                    </AlertDescription>
                  </>
                ) : (
                  <>
                    <AlertTitle>Unable to save hosts file</AlertTitle>
                    <AlertDescription>{saveError}</AlertDescription>
                  </>
                )}
              </div>
            </Alert>
          )}

        {!loading && !error && cleanupNotice && (
          <Alert variant="default" role="status">
            <AlertDescription>{cleanupNotice}</AlertDescription>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={dismissCleanupNotice}
            >
              Dismiss
            </Button>
          </Alert>
        )}

        {!loading && !error && history && viewMode === "raw" && (
          <HostsCodeEditor
            value={rawText}
            onChange={(nextValue) => {
              setRawText(nextValue);
              if (rawSyntaxErrors.length > 0) setRawSyntaxErrors([]);
              if (saveError) setSaveError(null);
            }}
            resolvedTheme={resolvedTheme}
            syntaxErrors={rawSyntaxErrors}
          />
        )}

        {!loading && !error && history && viewMode === "table" && (
          <HostsTable
            entries={entries}
            visibleEntries={visibleEntries}
            pagedEntries={pagedEntries}
            pageSize={PAGE_SIZE}
            safePage={safePage}
            totalPages={totalPages}
            searchQuery={searchQuery}
            activeFilter={activeFilter}
            sortState={sortState}
            filterCounts={filterCounts}
            issueFlagsByEntryId={issueFlagsByEntryId}
            activeSelectedIds={activeSelectedIds}
            allVisibleSelected={allVisibleSelected}
            someVisibleSelected={someVisibleSelected}
            editDraft={editDraft}
            errorsByEntryId={errorsByEntryId}
            lookupMetaByEntryId={lookupMetaByEntryId}
            selectedDnsServerName={selectedDnsServer.name}
            relookupEntryId={relookupEntryId}
            onSearchChange={handleSearchChange}
            onFilterChange={handleFilterChange}
            onSortChange={handleSortChange}
            onPageChange={setCurrentPage}
            onToggleSelectAllVisible={handleToggleSelectAllVisible}
            onToggleRowSelect={handleToggleRowSelect}
            onClearSelection={clearSelection}
            onBulkSetEnabled={handleBulkSetEnabled}
            onBulkDelete={handleBulkDelete}
            onToggleEntry={handleToggleEntry}
            onStartEdit={handleStartEdit}
            onEditDraftChange={setEditDraft}
            onSaveEdit={handleSaveEdit}
            onCancelEdit={() => setEditDraft(null)}
            onDeleteEntry={handleDeleteEntry}
            onRelookupRow={(entry) => void handleRelookupRow(entry)}
          />
        )}
      </main>

      {isAddOpen && (
        <AddEntryDialog
          ip={addIp}
          hostname={addHostname}
          comment={addComment}
          error={addError}
          submitting={submittingAdd}
          onIpChange={setAddIp}
          onHostnameChange={setAddHostname}
          onCommentChange={setAddComment}
          onSubmit={handleAddSubmit}
          onClose={handleCloseAdd}
        />
      )}

      {duplicatesPreview !== null && (
        <RemoveDuplicatesDialog
          preview={duplicatesPreview}
          onConfirm={handleConfirmDuplicates}
          onClose={closeDuplicatesPreview}
        />
      )}

      {conflictsPreview !== null && (
        <ResolveConflictsDialog
          preview={conflictsPreview}
          onResolve={(choices) => void handleConfirmResolveConflicts(choices)}
          onClose={closeConflictsPreview}
        />
      )}

      {importPreview !== null && (
        <ImportHostsDialog
          preview={importPreview}
          onMerge={handleConfirmImportMerge}
          onReplace={handleConfirmImportReplace}
          onClose={() => setImportPreview(null)}
        />
      )}

      {isRestoreOpen && (
        <RestoreBackupDialog
          backups={backups}
          loadingBackups={loadingBackups}
          selectedBackupId={selectedBackupId}
          backupPreview={backupPreview}
          loadingPreview={loadingPreview}
          restoringBackup={restoringBackup}
          restoreError={restoreError}
          onSelectBackup={(id) => void loadBackupPreview(id)}
          onConfirmRestore={() => void handleConfirmRestore()}
          onClose={handleCloseRestore}
        />
      )}

      {isUrlModalOpen && (
        <AddFromUrlDialog
          mode={urlModalMode}
          urlInput={urlInput}
          lookupLoading={urlLookupLoading}
          bulkApplying={bulkApplying}
          lookupError={urlLookupError}
          selectedDnsServer={selectedDnsServer}
          dohServers={dohServers}
          udpServers={udpServers}
          customDnsServers={customDnsServers}
          onModeChange={setUrlModalMode}
          onUrlInputChange={setUrlInput}
          onDnsServerChange={(id) => void handleDnsServerChange(id)}
          onOpenDnsManager={() => setIsDnsManagerOpen(true)}
          onSingleSubmit={handleUrlLookupSubmit}
          onApplyBulkEntries={handleApplyBulkEntries}
          onClose={handleCloseUrlModal}
        />
      )}

      {ipPicker && (
        <IpPickerDialog
          hostname={ipPicker.hostname}
          serverName={ipPicker.serverName}
          records={ipPicker.records}
          onPickIp={(record) => void handlePickIp(record)}
          onClose={closeIpPicker}
        />
      )}

      {isDnsManagerOpen && (
        <DnsServersDialog
          builtinServers={builtinDnsServers}
          customServers={customDnsServers}
          selectedServerId={selectedDnsServer.id}
          onSelectServer={(id) => void handleDnsServerChange(id)}
          onSaveCustomServers={handleSaveCustomDnsServers}
          onClose={() => setIsDnsManagerOpen(false)}
        />
      )}

      {isAboutOpen && <AboutDialog onClose={() => setIsAboutOpen(false)} />}

      {pendingUnsavedAction !== null && (
        <UnsavedChangesDialog
          action={pendingUnsavedAction}
          saving={saving}
          onCancel={handleUnsavedCancel}
          onDiscard={() => void handleUnsavedDiscard()}
          onSave={() => void handleUnsavedSave()}
        />
      )}
    </div>
  );
}

export default App;

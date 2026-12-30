import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { FeedbackBanner } from "@/types/editorState";
import type { RawSyntaxError, ValidationError } from "@/types/hostsApi";

export interface StatusBannersProps {
  loading: boolean;
  error: string | null;
  feedbackBanner: FeedbackBanner | null;
  onDismissFeedbackBanner: () => void;
  statusNotice: FeedbackBanner | null;
  onDismissStatusNotice: () => void;
  validationErrors: ValidationError[];
  rawSyntaxErrors: RawSyntaxError[];
  saveError: string | null;
  cleanupNotice: string | null;
  onDismissCleanupNotice: () => void;
}

/** Render loading, fatal load error, feedback, notification, validation/syntax/save error, and cleanup status banners. */
export function StatusBanners({
  loading,
  error,
  feedbackBanner,
  onDismissFeedbackBanner,
  statusNotice,
  onDismissStatusNotice,
  validationErrors,
  rawSyntaxErrors,
  saveError,
  cleanupNotice,
  onDismissCleanupNotice,
}: StatusBannersProps) {
  return (
    <>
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
          variant={feedbackBanner.kind === "error" ? "destructive" : "success"}
          role={feedbackBanner.kind === "error" ? "alert" : "status"}
        >
          <AlertDescription>{feedbackBanner.message}</AlertDescription>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onDismissFeedbackBanner}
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
            onClick={onDismissStatusNotice}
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
            onClick={onDismissCleanupNotice}
          >
            Dismiss
          </Button>
        </Alert>
      )}
    </>
  );
}

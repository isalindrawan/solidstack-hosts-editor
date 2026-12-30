import type { ValidationError } from "@/types/hostsApi";

// Type guard checking whether an unknown error matches the backend validation SaveError shape.
export function isValidationSaveError(
  err: unknown,
): err is { kind: "validation"; errors: ValidationError[] } {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { kind?: unknown }).kind === "validation" &&
    Array.isArray((err as { errors?: unknown }).errors)
  );
}

// Extracts a displayable error message from a string, Error instance, message-bearing object, or fallback value.
export function extractErrorMessage(err: unknown): string {
  if (typeof err === "string") return err;
  if (err instanceof Error) return err.message;
  if (
    typeof err === "object" &&
    err !== null &&
    "message" in err &&
    typeof (err as { message?: unknown }).message === "string"
  ) {
    return (err as { message: string }).message;
  }
  return String(err);
}

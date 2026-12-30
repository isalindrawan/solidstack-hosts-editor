export type PaginationItemEntry = number | "ellipsis";

/**
 * Returns 0-indexed page numbers and "ellipsis" markers for numbered pagination.
 */
export function getPaginationItems(
  currentPage: number,
  totalPages: number,
): PaginationItemEntry[] {
  if (totalPages <= 1) return [0];
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i);
  }

  const safeCurrent = Math.max(0, Math.min(currentPage, totalPages - 1));
  const last = totalPages - 1;

  if (safeCurrent <= 2) {
    return [0, 1, 2, "ellipsis", last];
  }

  if (safeCurrent >= last - 2) {
    return [0, "ellipsis", last - 2, last - 1, last];
  }

  return [
    0,
    "ellipsis",
    safeCurrent - 1,
    safeCurrent,
    safeCurrent + 1,
    "ellipsis",
    last,
  ];
}

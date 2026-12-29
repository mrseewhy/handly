/**
 * Pagination helpers shared by list pages.
 *
 * Offset pagination is deliberate: queues are sorted by `updated_at`/`created_at`
 * and the UI offers numbered pages, which is what support agents expect. The cap
 * keeps a hand-edited `?page=999999` from turning into a huge OFFSET scan.
 */

export const DEFAULT_PAGE_SIZE = 20;

/** Page sizes people can pick on list pages (the "Show" dropdown). */
export const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;
export type PageSizeOption = (typeof PAGE_SIZE_OPTIONS)[number];

/** Reads `?size=` as one of PAGE_SIZE_OPTIONS; anything else is the default. */
export function parsePageSize(raw: string | string[] | undefined): PageSizeOption {
  const value = Number.parseInt((Array.isArray(raw) ? raw[0] : raw) ?? "", 10);
  return (PAGE_SIZE_OPTIONS as readonly number[]).includes(value) ? (value as PageSizeOption) : DEFAULT_PAGE_SIZE;
}

/** Longest search people can type; anything past it is ignored. */
export const MAX_SEARCH_LENGTH = 100;

/** Reads `?q=`: trimmed, inner spaces collapsed, capped. Empty means no search. */
export function parseSearch(raw: string | string[] | undefined): string {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return (value ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_SEARCH_LENGTH);
}

/**
 * An ILIKE pattern that matches `query` anywhere, with `%`, `_` and `\`
 * taken literally, so searching "50%" finds "50%" and not everything.
 */
export function containsPattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Hard ceiling on `?page=` so a crafted URL cannot scan the whole table. */
const MAX_PAGE = 1_000;

export interface PageParams {
  page: number;
  pageSize: number;
  offset: number;
}

/** Reads a 1-based page number from search params, clamped to a sane range. */
export function parsePage(
  raw: string | string[] | undefined,
  pageSize = DEFAULT_PAGE_SIZE,
): PageParams {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const parsed = Number.parseInt(value ?? "1", 10);
  const page = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, MAX_PAGE) : 1;
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasPrevious: boolean;
  hasNext: boolean;
}

export function makePage<T>(
  items: T[],
  total: number,
  { page, pageSize }: PageParams,
): Page<T> {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return {
    items,
    page,
    pageSize,
    total,
    totalPages,
    hasPrevious: page > 1,
    hasNext: page < totalPages,
  };
}

/** "Showing 21–40 of 57 users", or "Showing 1 user" when it all fits on one page. */
export function describeRange(page: Page<unknown>, singular: string, plural: string): string {
  const noun = page.total === 1 ? singular : plural;
  if (page.total === 0) return `No ${plural}`;
  if (page.totalPages === 1) return `Showing ${page.total} ${noun}`;
  const first = (page.page - 1) * page.pageSize + 1;
  const last = first + page.items.length - 1;
  return `Showing ${first}–${last} of ${page.total} ${noun}`;
}

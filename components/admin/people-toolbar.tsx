"use client";

import Link from "next/link";
import { useRef } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PAGE_SIZE_OPTIONS } from "@/lib/pagination";

/**
 * Search (name or email) and page size for a people table. A plain GET form:
 * the URL carries `?q=` and `?size=`, so filtered views can be shared and
 * work without JavaScript. Changing the page size applies at once; a new
 * search or size always starts again on page 1.
 */
export function PeopleToolbar({
  action,
  q,
  size,
  noun,
}: {
  /** The page the form submits to, e.g. "/admin/users". */
  action: string;
  q: string;
  size: number;
  /** What the table lists, for labels: "users", "teammates". */
  noun: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={formRef}
      method="get"
      action={action}
      role="search"
      aria-label={`Search ${noun}`}
      className="flex flex-wrap items-end gap-3"
    >
      <div className="relative min-w-0 flex-1 basis-64">
        <label htmlFor={`${noun}-search`} className="sr-only">
          Search {noun} by name or email
        </label>
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <input
          id={`${noun}-search`}
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Search by name or email"
          maxLength={100}
          className="h-9 w-full rounded-md border border-border-strong bg-surface pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor={`${noun}-size`} className="text-sm text-muted-foreground">
          Show
        </label>
        <select
          id={`${noun}-size`}
          name="size"
          defaultValue={String(size)}
          onChange={() => formRef.current?.requestSubmit()}
          className="h-9 rounded-md border border-border-strong bg-surface px-3 pr-8 text-sm text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {PAGE_SIZE_OPTIONS.map((n) => (
            <option key={n} value={n}>
              {n} per page
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" variant="secondary">
        Search
      </Button>
      {q && (
        <Link
          href={size === PAGE_SIZE_OPTIONS[0] ? action : `${action}?size=${size}`}
          className="self-center text-sm font-medium text-primary hover:underline underline-offset-4"
        >
          Clear search
        </Link>
      )}
    </form>
  );
}

/**
 * Shown while a ticket list loads.
 *
 * Only list pages have a loading.tsx. It starts the response with a 200, so
 * a page that may answer 404 (a ticket, or a workspace that doesn't exist)
 * must not sit under one.
 */
export function TicketListSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading tickets">
      <div className="space-y-2">
        <div className="h-9 w-48 animate-pulse rounded-md bg-surface-muted" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded-md bg-surface-muted" />
      </div>
      <div className="divide-y divide-border rounded-lg border border-border bg-surface">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 p-4">
            <div className="h-4 w-16 animate-pulse rounded bg-surface-muted" />
            <div className="h-4 flex-1 animate-pulse rounded bg-surface-muted" />
            <div className="h-4 w-20 animate-pulse rounded bg-surface-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}

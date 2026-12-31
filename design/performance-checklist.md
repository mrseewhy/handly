# Performance checklist

Guidance for changes that affect speed. Nothing here is a benchmark.

## Current state
- Workspace and console pages render on the server for each request, because
  they depend on the host, the session and the database. Keep the app and the
  database in nearby regions.
- Client JavaScript is limited to interactive parts: theme, dialogs, toasts,
  forms, ticket list filters and the marketing address builder.
- Lists are paged at 20 rows. Ticket list pages have a loading skeleton.
- There are no product photos or screenshots on the site yet.
- Attachments are stored in Postgres and read whole into memory on upload and
  download, so large files are the slowest path
  ([review](../docs/project-review.md) item 2.4).

## Images, when they are added
- Use `next/image` with explicit `width` and `height`, so the layout does not
  shift.
- Set `sizes` to match the layout; do not use `100vw` for images inside cards.
- Do not lazy-load images above the fold.

## Lists
- Ticket search and status chips filter only the current page in the browser.
  Moving them to the database is a feature gap first (review item 2.6).
- Every ticket query filters on `organization_id`; keep it the first column of
  any new index.
- Consider virtualization only after measuring a real slow case.

## Measurement
- Measure a production build (`npm run build && npm start`), not the dev server.
- Run Lighthouse on the home page and pricing, and check Core Web Vitals on a
  ticket list and a ticket.
- Keep a before/after note whenever a component is made client-only.

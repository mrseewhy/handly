"use client";

import { useEffect } from "react";

/**
 * Marks <html data-hydrated="true"> once React is running in the browser.
 *
 * End-to-end tests wait for it before typing: input typed into a
 * server-rendered form before hydration is ignored by React, which made tests
 * flaky whenever the dev server was slow. Harmless in production.
 */
export function HydrationMarker() {
  useEffect(() => {
    document.documentElement.dataset.hydrated = "true";
  }, []);
  return null;
}

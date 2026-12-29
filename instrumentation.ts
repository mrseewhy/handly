import { productionConfigProblems } from "@/lib/env-check";

/**
 * Runs once when each server instance starts. In production, lists anything
 * missing from the configuration (docs/go-live.md) in the logs, so a
 * misconfigured deploy is obvious in the first lines rather than when a
 * customer hits the broken feature. /api/health reports the same check.
 */
export function register() {
  const problems = productionConfigProblems();
  for (const problem of problems) console.error(`[config] ${problem}`);
}

import "server-only";

import { headers } from "next/headers";
import { db } from "@/lib/db";
import { hitRateLimit, type RateLimitResult } from "@/lib/rate-limit-store";
import { hostnameOf } from "@/lib/tenant-host";

/**
 * Rate limiting for sign-in, sign-up, password resets, invitations, AI calls
 * and other abusable actions.
 *
 * Counters live in Postgres (lib/rate-limit-store.ts), so the limit holds
 * across every server instance. If the database cannot be reached the
 * limiter falls back to an in-memory window for that instance and logs it:
 * a rate limiter must not take sign-in down with it.
 */

interface Bucket {
  count: number;
  /** Epoch ms when the current window started. */
  startedAt: number;
}

const buckets = new Map<string, Bucket>();

/** Stops the fallback map growing without bound on a long-lived process. */
const MAX_BUCKETS = 10_000;

export type { RateLimitResult };

function memoryRateLimit(key: string, { limit, windowMs }: { limit: number; windowMs: number }): RateLimitResult {
  const now = Date.now();
  const bucket = buckets.get(key);

  if (!bucket || now - bucket.startedAt >= windowMs) {
    if (buckets.size >= MAX_BUCKETS) {
      const oldest = [...buckets.entries()].sort((a, b) => a[1].startedAt - b[1].startedAt)[0];
      if (oldest) buckets.delete(oldest[0]);
    }
    buckets.set(key, { count: 1, startedAt: now });
    return { ok: true, remaining: limit - 1, retryAfter: 0 };
  }

  bucket.count += 1;
  const retryAfter = Math.ceil((bucket.startedAt + windowMs - now) / 1000);
  if (bucket.count > limit) return { ok: false, remaining: 0, retryAfter };
  return { ok: true, remaining: Math.max(0, limit - bucket.count), retryAfter };
}

export async function rateLimit(
  key: string,
  options: { limit: number; windowMs: number },
): Promise<RateLimitResult> {
  // The E2E suite signs in repeatedly from one IP and would otherwise trip the
  // sign-in limit and fail for the wrong reason. Never set this in production.
  if (process.env.DISABLE_RATE_LIMIT === "1") {
    return { ok: true, remaining: options.limit, retryAfter: 0 };
  }
  try {
    return await hitRateLimit(db, key, options);
  } catch (error) {
    console.error("[rate-limit] database unavailable, limiting in memory for this instance", error);
    return memoryRateLimit(key, options);
  }
}

/**
 * Best-effort client identity for rate limiting.
 *
 * Reads `x-forwarded-for` because Vercel terminates TLS upstream. Falls back to
 * a constant so a missing header throttles everyone together rather than
 * silently disabling the limit.
 */
export async function clientKey(scope: string): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for");
  const ip = forwarded?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  // Keyed by host as well, so attempts against one workspace (acme.handly.com)
  // never use up another workspace's allowance from the same network.
  const host = hostnameOf(h.get("host") ?? "") || "unknown";
  return `${scope}:${host}:${ip}`;
}

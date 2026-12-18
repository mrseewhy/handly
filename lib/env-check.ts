/**
 * What a production deployment needs configured (docs/go-live.md). Pure, so
 * it is unit-tested; instrumentation.ts logs the problems at startup and
 * /api/health reports whether there are any.
 */

export function productionConfigProblems(env: Record<string, string | undefined> = process.env): string[] {
  if (env.NODE_ENV !== "production") return [];
  const problems: string[] = [];
  const missing = (name: string) => !env[name]?.trim();

  if (missing("DATABASE_URL")) problems.push("DATABASE_URL is not set.");
  if (missing("BETTER_AUTH_SECRET")) problems.push("BETTER_AUTH_SECRET is not set.");
  else if (env.BETTER_AUTH_SECRET!.length < 32) problems.push("BETTER_AUTH_SECRET should be at least 32 characters.");
  if (missing("ROOT_DOMAIN")) problems.push("ROOT_DOMAIN is not set.");
  else if (/localhost/.test(env.ROOT_DOMAIN!)) problems.push("ROOT_DOMAIN points at localhost.");

  if (missing("TURNSTILE_SITE_KEY") || missing("TURNSTILE_SECRET")) {
    problems.push("TURNSTILE_SITE_KEY and TURNSTILE_SECRET are not both set: sign-up is unavailable.");
  }

  const driver = env.EMAIL_DRIVER?.trim().toLowerCase();
  if (driver === "resend") {
    if (missing("RESEND_API_KEY") || missing("EMAIL_FROM")) problems.push("EMAIL_DRIVER=resend needs RESEND_API_KEY and EMAIL_FROM.");
  } else {
    problems.push("EMAIL_DRIVER is not \"resend\": invitations, resets and confirmations are only written to the log.");
  }

  if (missing("CRON_SECRET")) problems.push("CRON_SECRET is not set: the daily maintenance job is disabled.");
  if (env.DISABLE_RATE_LIMIT === "1") problems.push("DISABLE_RATE_LIMIT=1 must never be set in production.");
  return problems;
}

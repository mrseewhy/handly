import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import * as z from "zod";
import { handoffIdentifier } from "./handoff-token.ts";
import { landingPathFor, normaliseRole } from "../roles.ts";
import { safeRedirectPath } from "../safe-redirect.ts";

/**
 * GET /api/auth/handoff?token=…&to=…  (docs/multi-tenancy.md §5.4)
 *
 * Consumes a single-use handoff token (lib/auth/handoff-token.ts), creates a
 * session for its user on this workspace's host and redirects into the app.
 *
 * Runs on the workspace's own auth instance, whose adapter only sees that
 * workspace's users: a token minted for an Acme account is useless on
 * globex.handly.com, because the user lookup there finds nobody. The session
 * goes through the normal create hooks, so a suspended account is refused.
 *
 * Every failure lands on /sign-in rather than an error page: the person can
 * still sign in with the password they just chose.
 */
export function handoff(): BetterAuthPlugin {
  return {
    id: "handly-handoff",
    endpoints: {
      handoff: createAuthEndpoint(
        "/handoff",
        {
          method: "GET",
          query: z.object({ token: z.string().min(1), to: z.string().optional() }),
        },
        async (ctx) => {
          const failed = () => ctx.redirect("/sign-in?handoff=expired");

          const verification = await ctx.context.internalAdapter.consumeVerificationValue(
            handoffIdentifier(ctx.query.token),
          );
          // Consumed (deleted) either way, so a token never works twice.
          if (!verification || verification.expiresAt.getTime() < Date.now()) throw failed();

          const user = await ctx.context.internalAdapter.findUserById(verification.value);
          if (!user) throw failed();

          let session;
          try {
            session = await ctx.context.internalAdapter.createSession(user.id);
          } catch {
            // e.g. the account was suspended in the meantime.
            throw failed();
          }
          if (!session) throw failed();

          await setSessionCookie(ctx, { session, user });

          const role = normaliseRole((user as { role?: string | null }).role);
          throw ctx.redirect(safeRedirectPath(ctx.query.to) ?? landingPathFor(role));
        },
      ),
    },
  };
}

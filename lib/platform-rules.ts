/**
 * Rules for the super-admin console's destructive actions
 * (docs/multi-tenancy.md §10). Pure, so they are unit-tested.
 */

export type ReasonCheck = { ok: true; reason: string } | { ok: false; error: string };

/** A suspension needs a short reason: it is shown in the console and kept in the audit log. */
export function validateSuspendReason(input: string): ReasonCheck {
  const reason = input.trim().replace(/\s+/g, " ");
  if (reason.length < 3) return { ok: false, error: "Give a short reason (at least 3 characters)." };
  if (reason.length > 200) return { ok: false, error: "Keep the reason under 200 characters." };
  return { ok: true, reason };
}

/**
 * Why an organisation cannot be deleted yet, or null when it can.
 *
 * Deletion removes every ticket, account and file the workspace owns and
 * cannot be undone, so it takes two deliberate steps: suspend first (which
 * already locks everyone out and is reversible), then type the subdomain.
 */
export function deleteRefusal(
  organization: { slug: string; status: "active" | "suspended" },
  typedSlug: string,
): string | null {
  if (organization.status !== "suspended") return "Suspend the organisation before deleting it.";
  if (typedSlug.trim().toLowerCase() !== organization.slug) {
    return `Type "${organization.slug}" to confirm.`;
  }
  return null;
}

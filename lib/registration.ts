import { SUBDOMAIN_MAX_LENGTH, validateSubdomain } from "./tenant-host.ts";

/**
 * Organisation sign-up rules (docs/multi-tenancy.md §5.4), shared by the
 * root /register form and its server action. Pure, so it is unit-tested.
 */

export interface RegistrationInput {
  organizationName: string;
  subdomain: string;
  name: string;
  email: string;
  password: string;
}

export interface Registration {
  organizationName: string;
  slug: string;
  name: string;
  email: string;
  password: string;
}

export type RegistrationField = keyof RegistrationInput;

export type RegistrationCheck =
  | { ok: true; value: Registration }
  | { ok: false; fieldErrors: Partial<Record<RegistrationField, string>> };

export const PASSWORD_MIN_LENGTH = 12;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateRegistration(input: RegistrationInput): RegistrationCheck {
  const organizationName = input.organizationName.trim().replace(/\s+/g, " ");
  const name = input.name.trim().replace(/\s+/g, " ");
  const email = input.email.trim().toLowerCase();
  const fieldErrors: Partial<Record<RegistrationField, string>> = {};

  if (organizationName.length < 2 || organizationName.length > 60) {
    fieldErrors.organizationName = "Use 2 to 60 characters.";
  }

  const subdomain = validateSubdomain(input.subdomain);
  if (!subdomain.ok) fieldErrors.subdomain = subdomain.reason;

  if (name.length < 2 || name.length > 80) fieldErrors.name = "Enter your full name.";
  if (!EMAIL.test(email)) fieldErrors.email = "Enter a valid email address.";
  if (input.password.length < PASSWORD_MIN_LENGTH) {
    fieldErrors.password = `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  } else if (input.password.length > 128) {
    fieldErrors.password = "Use at most 128 characters.";
  }

  if (Object.keys(fieldErrors).length > 0 || !subdomain.ok) return { ok: false, fieldErrors };

  return {
    ok: true,
    value: { organizationName, slug: subdomain.slug, name, email, password: input.password },
  };
}

/**
 * A subdomain to suggest from an organisation name: "Acme Corp." → "acme-corp".
 * Only a suggestion; the person can change it and validateSubdomain decides.
 */
export function suggestSubdomain(organizationName: string): string {
  return organizationName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // strip accents: "Café" → "Cafe"
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SUBDOMAIN_MAX_LENGTH)
    .replace(/-+$/g, "");
}

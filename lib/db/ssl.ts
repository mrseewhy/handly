/**
 * TLS settings for a Postgres connection string.
 *
 * Managed Postgres (Neon and most others) terminates TLS with a certificate
 * chain that is not in the local trust store; the connection is still
 * encrypted, so certificate checks are relaxed. A plain local or CI Postgres
 * has no TLS at all: say so with `sslmode=disable` in the URL.
 *
 * Pure module, shared by the app, scripts and tests.
 */
export function sslFor(connectionString: string | undefined): false | { rejectUnauthorized: false } {
  return /[?&]sslmode=disable\b/.test(connectionString ?? "") ? false : { rejectUnauthorized: false };
}

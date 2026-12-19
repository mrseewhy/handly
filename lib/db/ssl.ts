/**
 * TLS settings for a Postgres connection string.
 *
 * Certificates are verified by default: an encrypted connection to a server
 * nobody checked is open to a man in the middle. Managed Postgres (Neon,
 * Supabase, RDS…) serves certificates that verify; Supabase and RDS publish CA
 * bundles for `sslrootcert`.
 *
 * When the URL carries `sslmode`, node-postgres applies it itself and it wins
 * over the `ssl` option, so nothing is set here:
 *   - `sslmode=disable` for a plain local or CI Postgres with no TLS;
 *   - `sslmode=require` / `verify-full` verify the certificate (pg treats
 *     require as verify-full);
 *   - `sslmode=no-verify` is the explicit, visible opt-out.
 * Without `sslmode`, TLS with verification.
 *
 * Pure module, shared by the app, scripts and tests.
 */
export function sslFor(connectionString: string | undefined): boolean | undefined {
  return /[?&]sslmode=/.test(connectionString ?? "") ? undefined : true;
}

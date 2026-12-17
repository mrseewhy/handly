import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { WorkspaceSuspended } from "@/components/tenant/workspace-suspended";
import { getTenant } from "@/lib/data/dal/tenant";

/**
 * Every tenant page (`acme.handly.com/...`, rewritten to `/t/acme/...` by
 * proxy.ts) renders inside this layout.
 *
 * The organisation is resolved from the host, not from the `[tenant]` param.
 * The param is only checked against it, so a path can never pick a tenant.
 */

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await getTenant();
  return { title: tenant ? `${tenant.name} · Handly` : "Handly" };
}

export default async function TenantLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ tenant: string }>;
}) {
  // Reads the host and the database on every request.
  await connection();

  const [{ tenant: slugFromPath }, tenant] = await Promise.all([params, getTenant()]);

  if (!tenant || tenant.slug !== slugFromPath) notFound();
  if (tenant.status !== "active") return <WorkspaceSuspended name={tenant.name} />;

  return children;
}

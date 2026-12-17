import type { Metadata } from "next";
import { SignUpForm } from "@/components/auth/sign-up-form";
import { requireTenant } from "@/lib/data/dal/tenant";

export const metadata: Metadata = {
  title: "Create account · Handly",
};

export default async function SignUpPage() {
  const tenant = await requireTenant();
  return <SignUpForm workspace={tenant.name} />;
}

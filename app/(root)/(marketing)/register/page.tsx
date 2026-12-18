import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { RegisterForm } from "@/components/auth/register-form";
import { getRootDomain } from "@/lib/tenant-host";
import { turnstileSiteKey } from "@/lib/turnstile/server";

export const metadata: Metadata = {
  title: "Create your workspace · Handly",
};

/** Organisation sign-up: the only way to create an account on the root domain. */
export default async function RegisterPage() {
  // ROOT_DOMAIN is read at request time, not baked in at build.
  await connection();

  return (
    <section className="flex justify-center px-4 py-16 md:py-24">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <h1 className="text-3xl font-semibold tracking-tight">Create your workspace</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Your team gets its own Handly at its own address.
          </p>
        </div>
        <RegisterForm rootDomain={getRootDomain()} turnstileSiteKey={turnstileSiteKey()} />
        <p className="mt-6 text-center text-sm text-muted-foreground">
          Already have a workspace?{" "}
          <Link href="/sign-in" className="font-medium text-primary hover:underline underline-offset-4">
            Sign in
          </Link>
        </p>
      </div>
    </section>
  );
}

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
export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ name?: string | string[] }>;
}) {
  // ROOT_DOMAIN is read at request time, not baked in at build.
  await connection();
  const { name } = await searchParams;
  // From the home page's address builder; only ever a field's starting value.
  const defaultName = (typeof name === "string" ? name : "").trim().slice(0, 80);

  return (
    <section className="flex justify-center px-4 py-16 md:py-24">
      <div className="w-full max-w-md">
        <div className="mb-8">
          <h1 className="font-heading text-4xl text-foreground">Create your workspace</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
            Your team gets its own help desk at its own address. You&apos;ll be the owner, and you can invite everyone else once you&apos;re in.
          </p>
        </div>
        <RegisterForm
          rootDomain={getRootDomain()}
          turnstileSiteKey={turnstileSiteKey()}
          defaultOrganizationName={defaultName}
        />
        <p className="mt-6 text-sm text-muted-foreground">
          Already have a workspace?{" "}
          <Link href="/sign-in" className="font-medium text-primary hover:underline underline-offset-4">
            Sign in
          </Link>
        </p>
      </div>
    </section>
  );
}

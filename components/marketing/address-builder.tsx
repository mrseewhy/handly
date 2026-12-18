"use client";

import { useId, useState } from "react";
import { buttonClasses } from "@/components/ui/button";
import { suggestSubdomain } from "@/lib/registration";

/**
 * Hero form: type a company name, see the workspace address it becomes, then
 * carry the name into /register. Uses the same slug rule as sign-up.
 */
export function AddressBuilder({ rootDomain }: { rootDomain: string }) {
  const id = useId();
  const [name, setName] = useState("");
  const slug = suggestSubdomain(name);
  const host = rootDomain.replace(/:\d+$/, "");

  return (
    <form action="/register" method="get" className="max-w-md">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        Your company
      </label>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input
          id={id}
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Acme Inc."
          autoComplete="organization"
          maxLength={80}
          className="h-12 w-full min-w-0 rounded-md sm:flex-1 border border-border-strong bg-surface px-4 text-base text-foreground placeholder:text-subtle-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <button type="submit" className={buttonClasses({ size: "lg", className: "h-12 px-6" })}>
          Create workspace
        </button>
      </div>
      <p className="mt-3 text-[15px] text-muted-foreground" aria-live="polite">
        Your desk will live at{" "}
        <span className="font-ticket text-[17px] font-semibold text-foreground">
          <span className={slug ? "text-primary" : undefined}>{slug || "your-company"}</span>.{host}
        </span>
      </p>
    </form>
  );
}

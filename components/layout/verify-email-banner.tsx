"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MailWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { resendVerificationEmail } from "@/lib/data/actions/auth";

/**
 * Shown to anyone whose email address is not confirmed yet. Customers need a
 * confirmed address to open tickets; staff are asked so that password resets
 * reach them.
 */
export function VerifyEmailBanner({ email, staff = false }: { email: string; staff?: boolean }) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [sent, setSent] = useState(false);

  function resend() {
    startTransition(async () => {
      const result = await resendVerificationEmail();
      if (!result.ok) {
        toast({ tone: "error", title: "Could not send", description: result.error });
        return;
      }
      setSent(true);
      toast({ tone: "success", title: "Confirmation email sent", description: `Check ${email}.` });
    });
  }

  return (
    <div
      role="status"
      className="mb-6 flex flex-col gap-3 rounded-md border border-warning/40 bg-warning-subtle px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="flex items-start gap-2">
        <MailWarning className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
        <span>
          Confirm your email address (<span className="font-medium">{email}</span>)
          {staff ? " so password resets and notices reach you." : " to open tickets."} We sent you a link when you
          signed up.
        </span>
      </p>
      <Button variant="secondary" size="sm" onClick={resend} disabled={pending || sent} className="shrink-0">
        {pending ? "Sending…" : sent ? "Sent" : "Send a new link"}
      </Button>
    </div>
  );
}

/**
 * After following the confirmation link, people land on `?verified=1`: say
 * so once, then tidy the address bar.
 */
export function EmailConfirmedNotice({ staff = false }: { staff?: boolean } = {}) {
  const { toast } = useToast();
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const shown = useRef(false);

  useEffect(() => {
    if (params.get("verified") !== "1" || shown.current) return;
    shown.current = true;
    toast({
      tone: "success",
      title: "Email confirmed",
      description: staff ? "Thanks, your address is confirmed." : "You can now open tickets.",
    });
    router.replace(pathname);
  }, [params, pathname, router, toast, staff]);

  return null;
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { FieldError, FieldHint, Input, Label } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { addCustomDomain, checkCustomDomain, removeCustomDomain } from "@/lib/data/actions/domains";

export interface DomainView {
  hostname: string;
  status: "pending" | "active";
  lastError: string | null;
  lastCheckedAt: string | null;
}

interface Props {
  domain: DomainView | null;
  /** Where the CNAME record must point, e.g. custom.handly.com. */
  target: string;
  /** The workspace's subdomain address, e.g. acme.handly.com. */
  subdomainHost: string;
  /** How a custom domain is opened in this environment (http locally). */
  protocol: "http" | "https";
  /** Port suffix in development (":3000"), empty in production. */
  portSuffix: string;
}

/** Add, verify and remove the workspace's custom domain. */
export function DomainSettings({ domain, target, subdomainHost, protocol, portSuffix }: Props) {
  const { toast } = useToast();
  // Absolute URLs on another host: the router does a full browser navigation.
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [hostname, setHostname] = useState("");
  const [error, setError] = useState<string | null>(null);

  function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await addCustomDomain(hostname);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setHostname("");
      toast({ tone: "success", title: "Domain added", description: `Now create the DNS record for ${result.data.hostname}.` });
    });
  }

  function check() {
    setError(null);
    startTransition(async () => {
      const result = await checkCustomDomain();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast(
        result.data.active
          ? { tone: "success", title: "Domain verified", description: "Your workspace is now served there." }
          : { tone: "error", title: "Not verified yet", description: result.data.error ?? "The record was not found." },
      );
      // A failed check takes the domain out of service; if this page is open
      // on it, continue on the subdomain.
      if (!result.data.active && window.location.hostname === result.data.hostname) {
        router.push(`${result.data.subdomainOrigin}/admin/domain`);
      }
    });
  }

  function remove() {
    setError(null);
    startTransition(async () => {
      const result = await removeCustomDomain();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast({ tone: "success", title: "Domain removed", description: `Your workspace is served at ${subdomainHost} again.` });
      // This address just stopped serving the workspace: continue on the subdomain.
      if (domain && window.location.hostname === domain.hostname) {
        router.push(`${result.data.subdomainOrigin}/admin/domain`);
      }
    });
  }

  if (!domain) {
    return (
      <Card>
        <CardContent className="space-y-4 p-6">
          <p className="text-sm text-muted-foreground">
            Your workspace is at <span className="font-mono text-foreground">{subdomainHost}</span>. You can also serve
            it at an address of your own, such as <span className="font-mono">support.yourcompany.com</span>. Your
            data stays exactly where it is; this only adds an address.
          </p>
          <form method="post" onSubmit={add} className="flex flex-col gap-3 sm:flex-row sm:items-end" noValidate>
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="custom-domain">Custom domain</Label>
              <Input
                id="custom-domain"
                placeholder="support.yourcompany.com"
                value={hostname}
                onChange={(e) => setHostname(e.target.value)}
                autoCapitalize="none"
                spellCheck={false}
                disabled={pending}
              />
            </div>
            <Button type="submit" disabled={pending || !hostname.trim()}>
              {pending ? "Adding…" : "Add domain"}
            </Button>
          </form>
          {error && <FieldError role="alert">{error}</FieldError>}
        </CardContent>
      </Card>
    );
  }

  const active = domain.status === "active";
  return (
    <Card>
      <CardContent className="space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-mono text-sm">{domain.hostname}</p>
            <p className="mt-1 flex items-center gap-1.5 text-[13px]">
              {active ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden />
                  <span className="text-success">Active</span>
                  <span className="text-muted-foreground">
                    · {subdomainHost} redirects here
                  </span>
                </>
              ) : (
                <>
                  <Clock className="h-3.5 w-3.5 text-warning" aria-hidden />
                  <span className="text-warning">Waiting for DNS</span>
                </>
              )}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={check} disabled={pending}>
              {pending ? "Checking…" : active ? "Check again" : "Check now"}
            </Button>
            <Button variant="ghost" className="text-danger hover:bg-danger-subtle hover:text-danger" onClick={remove} disabled={pending}>
              Remove
            </Button>
          </div>
        </div>

        {active ? (
          <p className="text-sm text-muted-foreground">
            Your workspace is served at{" "}
            <a className="font-mono text-primary hover:underline underline-offset-4" href={`${protocol}://${domain.hostname}${portSuffix}`}>
              {domain.hostname}
            </a>
            . People signed in on the old address sign in once more there. Keep the DNS record in place: if it is
            removed, the workspace goes back to {subdomainHost}.
          </p>
        ) : (
          <div className="space-y-2">
            <p className="text-sm">Create this record at your DNS provider, then check again:</p>
            <table className="w-full rounded-md border border-border text-sm">
              <thead>
                <tr className="bg-surface-muted text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th scope="col" className="px-3 py-2">Type</th>
                  <th scope="col" className="px-3 py-2">Name</th>
                  <th scope="col" className="px-3 py-2">Value</th>
                </tr>
              </thead>
              <tbody>
                <tr className="font-mono text-[13px]">
                  <td className="px-3 py-2">CNAME</td>
                  <td className="px-3 py-2">{domain.hostname}</td>
                  <td className="px-3 py-2">{target}</td>
                </tr>
              </tbody>
            </table>
            <FieldHint>DNS changes can take from a few minutes to a few hours to appear.</FieldHint>
            {domain.lastError && (
              <p className="text-[13px] text-muted-foreground">Last check: {domain.lastError}</p>
            )}
          </div>
        )}
        {error && <FieldError role="alert">{error}</FieldError>}
      </CardContent>
    </Card>
  );
}

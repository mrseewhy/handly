import Link from "next/link";
import { cn } from "@/lib/cn";

/** The Handly mark: a ticket with notched sides and an H (same geometry as app/icon.svg). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("h-7 w-7 shrink-0", className)}>
      <mask id="handly-notch">
        <rect width="32" height="32" fill="#fff" />
        <circle cx="1" cy="16" r="4.5" fill="#000" />
        <circle cx="31" cy="16" r="4.5" fill="#000" />
      </mask>
      <rect x="1" y="4" width="30" height="24" rx="4" fill="var(--primary)" mask="url(#handly-notch)" />
      <path
        d="M11.5 10v12M20.5 10v12M11.5 16h9"
        fill="none"
        stroke="var(--primary-foreground)"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Logo({
  href = "/",
  className,
}: {
  href?: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-2 rounded-md text-foreground",
        className,
      )}
    >
      <LogoMark />
      <span className="text-[19px] font-extrabold tracking-tight [font-stretch:112%]">Handly</span>
    </Link>
  );
}

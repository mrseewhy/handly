import type { Metadata } from "next";
import { PlatformForgotPasswordForm } from "@/components/platform/platform-password-forms";

export const metadata: Metadata = {
  title: "Reset password · Handly platform",
};

export default function PlatformForgotPasswordPage() {
  return (
    <>
      <div className="space-y-1.5">
        <h1 className="app-title text-3xl">Reset your password</h1>
        <p className="text-sm text-muted-foreground">
          Enter the email of your platform account and we&apos;ll send a link to choose a new password.
        </p>
      </div>
      <PlatformForgotPasswordForm />
    </>
  );
}

"use client";

import { Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Input,
  Label,
  Select,
  Textarea,
  FieldHint,
  FieldError,
} from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { rules, useFormFields } from "@/lib/use-form-fields";
import { useState } from "react";
import { submitContactMessage } from "@/lib/data/actions/contact";

const expectations = [
  {
    title: "Who reads it",
    detail: "The people who build Handly. Your message lands in our own inbox, not a mailing list.",
  },
  {
    title: "What to ask",
    detail: "Plans and pricing, a workspace you've set up, a custom domain that won't verify, or anything else.",
  },
  {
    title: "How we reply",
    detail: "By email, to the address you give here.",
  },
];

const TOPICS = [
  { value: "sales", label: "Sales and pricing" },
  { value: "support", label: "Product support" },
  { value: "migration", label: "Moving to Handly" },
  { value: "other", label: "Something else" },
];

const formRules = {
  name: rules.minLength(2, "Enter your name."),
  email: rules.email(),
  topic: rules.choice("Choose a topic."),
  message: rules.minLength(10, "Write at least a short message."),
};

export function ContactForm() {
  const { toast } = useToast();
  const { values, errors, setValue, touchAll, isValid } = useFormFields({
    rules: formRules,
  });
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    touchAll();
    if (!isValid || pending) return;

    setFormError(null);
    setPending(true);
    const result = await submitContactMessage({
      name: values.name ?? "",
      email: values.email ?? "",
      topic: values.topic ?? "other",
      message: values.message ?? "",
    });
    setPending(false);

    if (!result.ok) {
      setFormError(result.error);
      return;
    }

    setSent(true);
    toast({
      tone: "success",
      title: "Message received",
      description: "Your message is with the Handly team.",
    });
  }

  return (
    <>
      <section className="mx-auto grid max-w-6xl gap-12 px-5 pb-20 md:px-8 lg:grid-cols-[1fr_1.2fr] lg:gap-16">
        <dl className="h-fit divide-y divide-border border-y border-border">
          {expectations.map((item) => (
            <div key={item.title} className="py-5">
              <dt className="text-[17px] font-semibold text-foreground">{item.title}</dt>
              <dd className="mt-1.5 max-w-md text-[15px] leading-relaxed text-muted-foreground">{item.detail}</dd>
            </div>
          ))}
        </dl>

        <Card className="h-fit">
          <CardContent className="space-y-4 p-6">
            <div>
              <h2 className="text-lg font-semibold">
                {sent ? "Message sent" : "Send a message"}
              </h2>
            </div>

            {sent ? (
              <div className="rounded-md border border-border bg-success-subtle p-4 text-sm text-foreground">
                <p className="flex items-center gap-2">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-success/20 text-success">
                    <Mail className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  We received your message and will reply to {values.email} by email.
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="contact-name">Name</Label>
                    <Input
                      id="contact-name"
                      name="name"
                      placeholder="Your name"
                      value={values.name ?? ""}
                      onChange={(e) => setValue("name", e.target.value)}
                      aria-invalid={errors.name ? true : undefined}
                      aria-describedby={errors.name ? "contact-name-error" : undefined}
                    />
                    {errors.name && (
                      <FieldError id="contact-name-error" className="mt-1">
                        {errors.name}
                      </FieldError>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="contact-email">Work email</Label>
                    <Input
                      id="contact-email"
                      name="email"
                      type="email"
                      inputMode="email"
                      placeholder="you@company.com"
                      value={values.email ?? ""}
                      onChange={(e) => setValue("email", e.target.value)}
                      aria-invalid={errors.email ? true : undefined}
                      aria-describedby={errors.email ? "contact-email-error" : undefined}
                    />
                    {errors.email && (
                      <FieldError id="contact-email-error" className="mt-1">
                        {errors.email}
                      </FieldError>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contact-topic">Topic</Label>
                  <Select
                    id="contact-topic"
                    name="topic"
                    value={values.topic ?? ""}
                    onChange={(e) => setValue("topic", e.target.value)}
                    aria-invalid={errors.topic ? true : undefined}
                    aria-describedby={errors.topic ? "contact-topic-error" : undefined}
                  >
                    <option value="" disabled>
                      Choose a topic…
                    </option>
                    {TOPICS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                  {errors.topic && (
                    <FieldError id="contact-topic-error" className="mt-1">
                      {errors.topic}
                    </FieldError>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="contact-message">Message</Label>
                  <Textarea
                    id="contact-message"
                    name="message"
                    rows={6}
                    placeholder="How can we help?"
                    value={values.message ?? ""}
                    onChange={(e) => setValue("message", e.target.value)}
                    aria-invalid={errors.message ? true : undefined}
                    aria-describedby={errors.message ? "contact-message-error" : undefined}
                  />
                  <FieldHint>The more context you share, the better our first reply.</FieldHint>
                  {errors.message && (
                    <FieldError id="contact-message-error" className="mt-1">
                      {errors.message}
                    </FieldError>
                  )}
                </div>

                {formError && (
                  <p role="alert" className="text-[13px] text-danger">
                    {formError}
                  </p>
                )}

                <Button type="submit" className="w-full sm:w-auto" disabled={pending}>
                  {pending ? "Sending…" : "Send message"}
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </section>
    </>
  );
}

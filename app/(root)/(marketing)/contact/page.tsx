import type { Metadata } from "next";
import { ContactForm } from "@/components/contact/contact-form";

export const metadata: Metadata = {
  title: "Contact · Handly",
};

export default function ContactPage() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-5 pb-12 pt-14 md:px-8 lg:pt-20">
        <h1 className="font-display max-w-3xl text-5xl text-foreground md:text-6xl">
          Write to us
        </h1>
        <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
          Questions about Handly, your workspace or pricing. Every message is read by a person.
        </p>
      </section>

      <ContactForm />
    </>
  );
}

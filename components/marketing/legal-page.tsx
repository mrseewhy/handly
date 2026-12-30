import { SUPPORT_EMAIL } from "@/lib/legal";

export interface LegalSection {
  title: string;
  /** A string is a paragraph; a list is shown as bullets. */
  body: Array<string | string[]>;
}

/** Shared layout for the privacy policy and the terms. */
export function LegalPage({
  title,
  intro,
  updated,
  sections,
}: {
  title: string;
  intro: string;
  updated: string;
  sections: LegalSection[];
}) {
  return (
    <article className="mx-auto max-w-3xl px-5 pb-20 pt-14 md:px-8 lg:pt-20">
      <h1 className="font-display text-5xl text-foreground md:text-6xl">{title}</h1>
      <p className="mt-6 text-lg leading-relaxed text-muted-foreground">{intro}</p>
      <p className="mt-3 text-[13px] text-muted-foreground">Last updated {updated}</p>

      <div className="mt-12 space-y-10">
        {sections.map((section) => (
          <section key={section.title}>
            <h2 className="font-heading text-2xl text-foreground">{section.title}</h2>
            <div className="mt-3 space-y-3 text-[15px] leading-relaxed text-muted-foreground">
              {section.body.map((block, i) =>
                typeof block === "string" ? (
                  <p key={i}>{block}</p>
                ) : (
                  <ul key={i} className="list-disc space-y-2 pl-5">
                    {block.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ),
              )}
            </div>
          </section>
        ))}

        <section>
          <h2 className="font-heading text-2xl text-foreground">Contact</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">
            Write to{" "}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="font-medium text-primary underline decoration-primary/30 underline-offset-4 hover:decoration-primary"
            >
              {SUPPORT_EMAIL}
            </a>
            .
          </p>
        </section>
      </div>
    </article>
  );
}

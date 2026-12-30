/**
 * What someone agrees to by signing up. The pages live on the main site, so
 * workspace forms pass its address; there, the links are plain paths.
 */
export function LegalNotice({ siteOrigin = "" }: { siteOrigin?: string }) {
  const link = "font-medium text-primary hover:underline underline-offset-4";
  return (
    <p className="text-center text-[13px] text-muted-foreground">
      By signing up you agree to Handly&apos;s{" "}
      <a href={`${siteOrigin}/terms`} target="_blank" rel="noopener" className={link}>
        terms
      </a>{" "}
      and{" "}
      <a href={`${siteOrigin}/privacy`} target="_blank" rel="noopener" className={link}>
        privacy policy
      </a>
      .
    </p>
  );
}

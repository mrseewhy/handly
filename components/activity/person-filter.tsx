import { buttonClasses } from "@/components/ui/button";

/**
 * "Show activity for" filter: a plain GET form, so it works without
 * JavaScript and the filtered view has a shareable URL (`?person=<id>`).
 */
export function PersonFilter({
  people,
  selected,
  action,
}: {
  people: Array<{ id: string; name: string }>;
  selected?: string;
  /** The page the form submits to. */
  action: string;
}) {
  return (
    <form method="get" action={action} className="flex flex-wrap items-end gap-2">
      <div className="space-y-1.5">
        <label htmlFor="activity-person" className="block text-sm font-medium text-foreground">
          Show activity for
        </label>
        <select
          id="activity-person"
          name="person"
          defaultValue={selected ?? ""}
          className="h-9 min-w-56 rounded-md border border-border-strong bg-surface px-3 pr-8 text-sm text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <option value="">Everyone</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className={buttonClasses({ variant: "secondary" })}>
        Show
      </button>
    </form>
  );
}

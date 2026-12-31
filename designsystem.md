# Handly Design System

Design system for **Handly**, a multi-tenant help desk: each company gets a workspace at its own address, where customers open tickets and staff answer them with optional AI triage and reply drafts.

**Direction: carbon-copy tickets.** The palette and type come from service-desk ticket forms: carbon-ink blue on form-white paper, a canary-yellow copy for the AI's suggestions, a red stamp for urgency, and a ticket stub with a perforated edge as the one illustrative motif.
Stack: Next.js 16 (App Router), React, Tailwind CSS v4, `lucide-react`. Theme switching is our own code (§3.3).

---

## 1. Principles

1. **Calm under pressure.** Support teams work in high-volume, high-stress situations. The UI stays quiet so urgent items can stand out.
2. **Scannable first.** Agents scan queues all day. Status, priority, and age must be readable in under a second.
3. **Density with breathing room.** Compact tables and lists, but generous spacing around groups.
4. **Color means something.** Color is reserved for status, priority, and actions. Never decorative.
5. **Both themes are first class.** Every token and component is designed for light and dark at the same time.
6. **Accessible by default.** WCAG AA contrast, visible focus rings, full keyboard support, no color-only signals.

---

## 2. Color

### 2.1 Brand palette

Carbon ink is the primary colour, and also the text colour: the product reads like a filled-in form. Canary is reserved for AI suggestions and text selection, so yellow always means "the AI proposed this".

| Token                | Light     | Dark      | Use                                                       |
| -------------------- | --------- | --------- | --------------------------------------------------------- |
| `primary`            | `#24358F` | `#A9B6FF` | Carbon ink: primary buttons, links, active nav, focus ring |
| `primary-hover`      | `#1C2A75` | `#C4CDFF` | Hover state for primary                                   |
| `primary-active`     | `#162160` | `#DBE1FF` | Pressed state                                             |
| `primary-foreground` | `#FFFFFF` | `#0E1230` | Text/icons on primary                                     |
| `primary-subtle`     | `#E6E9F7` | `#222A63` | Selected rows, soft badges, active nav background         |
| `accent`             | `#F5D547` | `#F5D547` | Canary: AI suggestions, highlights, selection             |
| `accent-foreground`  | `#2A2200` | `#2A2200` | Text on canary                                            |
| `accent-subtle`      | `#FDF6D3` | `#3A3317` | Canary background wash                                    |

### 2.2 Neutrals (surfaces, text, borders)

Neutrals are tinted toward the ink, never pure grey. Dark mode is deep carbon navy, not black.

| Token               | Light     | Dark      | Use                                                   |
| ------------------- | --------- | --------- | ----------------------------------------------------- |
| `background`        | `#F4F5F7` | `#0E1230` | Form-white canvas                                     |
| `surface`           | `#FFFFFF` | `#151A3D` | Cards, panels, tables                                 |
| `surface-elevated`  | `#FFFFFF` | `#1C2250` | Popovers, dropdowns, modals                           |
| `surface-muted`     | `#ECEEF3` | `#121738` | Table headers, input fills, ticket stubs              |
| `border`            | `#DADDE7` | `#2A3163` | Default borders, dividers                             |
| `border-strong`     | `#BCC1D3` | `#3A4380` | Inputs, emphasized dividers                           |
| `foreground`        | `#161D45` | `#E9ECF8` | Primary text (ink)                                    |
| `muted-foreground`  | `#4F5677` | `#A3AACB` | Secondary text, captions, placeholders                |
| `subtle-foreground` | `#7F86A3` | `#737DA8` | Disabled text, tertiary meta (not for essential info) |

### 2.3 Semantic colors

| Token            | Light     | Dark      | Use                                               |
| ---------------- | --------- | --------- | ------------------------------------------------- |
| `success`        | `#0F7A52` | `#4FD1A0` | Resolved, positive confirmations                  |
| `success-subtle` | `#E3F4EC` | `#10332C` | Success backgrounds                               |
| `warning`        | `#B45F06` | `#F3B94E` | Pending, approaching SLA                          |
| `warning-subtle` | `#FDF0DC` | `#382A12` | Warning backgrounds                               |
| `danger`         | `#C2342B` | `#FF8A7F` | Stamp red: errors, urgent, SLA breached, destructive |
| `danger-subtle`  | `#FBE7E5` | `#3D1A22` | Danger backgrounds                                |
| `info`           | `#1D6FB8` | `#6CB8F5` | Open/new tickets, informational notices           |
| `info-subtle`    | `#E3EFF9` | `#13294A` | Info backgrounds                                  |

### 2.4 Ticket status colors

Always pair color with a label and an icon.

| Status                        | Token             | Light     | Dark      | Icon (lucide)  |
| ----------------------------- | ----------------- | --------- | --------- | -------------- |
| Open                          | `status-open`     | `#1D6FB8` | `#6CB8F5` | `CircleDot`    |
| In progress                   | `status-progress` | `#6D3FC4` | `#B9A0FF` | `Loader`       |
| Pending (waiting on customer) | `status-pending`  | `#B45F06` | `#F3B94E` | `Clock`        |
| On hold                       | `status-hold`     | `#5D6684` | `#A3AACB` | `PauseCircle`  |
| Resolved                      | `status-resolved` | `#0F7A52` | `#4FD1A0` | `CheckCircle2` |
| Closed                        | `status-closed`   | `#6B7088` | `#8F97BB` | `Archive`      |

### 2.5 Priority colors

| Priority | Token             | Light     | Dark      | Icon (lucide)     |
| -------- | ----------------- | --------- | --------- | ----------------- |
| Urgent   | `priority-urgent` | `#C2342B` | `#FF8A7F` | `AlertOctagon`    |
| High     | `priority-high`   | `#C4520F` | `#FFA66B` | `ArrowUpCircle`   |
| Medium   | `priority-medium` | `#B45F06` | `#F3B94E` | `MinusCircle`     |
| Low      | `priority-low`    | `#5D6684` | `#A3AACB` | `ArrowDownCircle` |

### 2.6 SLA indicator

| State    | Color                   | Rule                                          |
| -------- | ----------------------- | --------------------------------------------- |
| On track | `success`               | More than 12 hours left, or already resolved  |
| At risk  | `warning`               | 12 hours or less left                         |
| Critical | `danger`                | 4 hours or less left                          |
| Breached | `danger` + filled badge | Time exceeded                                 |

The bands are fixed hours, whatever the priority (`slaStateFor` in `lib/data/dal/tickets.ts`), so an urgent ticket (4-hour SLA) is critical from the start and a high one (8 hours) starts at risk.

### 2.7 Contrast rules

- Body text on any surface: minimum 4.5:1.
- Large text (18px+ or 14px bold) and UI components: minimum 3:1.
- Never rely on color alone. Status and priority always include a text label or icon.
- Run every final token pair through a contrast checker before shipping. The values above are strong starting points, not a substitute for testing.

---

## 3. Theme implementation (Tailwind CSS v4)

### 3.1 Install

```bash
npm install lucide-react
```

### 3.2 `app/globals.css`

`app/globals.css` is the source of truth for every token in §2 (light in `:root`, dark in `.dark`) and exposes them to Tailwind through `@theme inline`, so `bg-surface`, `text-muted-foreground`, `bg-accent` and the rest work as utilities. It also defines the type utilities in §4 and the perforation and suggestion animations in §8. Change tokens there and update the tables above in the same change.

### 3.3 `components/theme-provider.tsx`

Our own provider, in place of `next-themes`, whose client-rendered script React 19 rejects. It keeps the choice (`light`, `dark` or `system`, the default) in localStorage, follows the operating system while on `system`, sets the `light` or `dark` class on `<html>`, and turns transitions off during a switch. Read it with `useTheme()` from the same file.

`lib/theme-script.ts` holds the small script that applies the stored theme before first paint. The server layout renders it.

### 3.4 `app/layout.tsx`

Renders the no-flash theme script in `<head>`, loads Archivo once, with its width axis, and puts its CSS variable on `<body>`:

```tsx
import { Archivo } from "next/font/google";

const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  axes: ["wdth"],
});

// <body className={archivo.variable}>
```

### 3.5 Theme toggle

`components/theme-toggle.tsx` is a menu with Light, Dark and System. Its button shows the theme in effect, and the menu closes on Esc or a click outside.

---

## 4. Typography

**One family: Archivo**, loaded in `app/layout.tsx` with its width axis (`axes: ["wdth"]`). Width does the work a second typeface would: wide for headlines, normal for reading, condensed for ticket numbers. There is no monospace face.

| Utility         | Width | Weight | Use                                                            |
| --------------- | ----- | ------ | -------------------------------------------------------------- |
| `font-display`  | 118%  | 800    | Marketing headlines (line-height 0.98, tracking −0.025em)      |
| `font-heading`  | 108%  | 700    | Marketing section headings                                     |
| `h1.app-title`  | 108%  | 700    | Page titles inside the app (`PageHeader`, auth pages)          |
| (default)       | 100%  | 400    | Body and UI text                                               |
| `font-ticket` / `font-mono` | 78% | as set | Ticket IDs (`HND-1042`), counts, SLA timers, prices: tabular figures |

| Style      | Size / Line height | Tailwind                       | Use                                    |
| ---------- | ------------------ | ------------------------------ | -------------------------------------- |
| Display    | 44–68 / 0.98       | `font-display text-5xl…`       | Marketing hero and page titles         |
| H1         | 30 / 36            | `app-title text-3xl`           | App page titles                        |
| H2         | 30–36              | `font-heading text-3xl`        | Marketing sections                     |
| H3         | 18 / 28            | `text-lg font-semibold`        | Card titles, panel headings            |
| Body       | 14 / 22            | `text-sm`                      | Default app UI text                    |
| Body large | 15–17 / 1.6        | `text-[15px]`, `text-lg`       | Marketing copy, ticket conversation    |
| Small      | 13 / 18            | `text-[13px]`                  | Table meta, helper text                |

Rules:

- Labels are sentence case and semibold. No all-caps or tracked-out labels.
- Default app UI text is **14px**; marketing body text is **15–17px**. Keep lines under 80 characters (`max-w-xl`/`max-w-2xl`).
- Headings use `text-wrap: balance`, paragraphs `text-wrap: pretty` (set in `globals.css`).

---

## 5. Spacing, layout, and shape

### 5.1 Spacing scale (4px base)

`1 = 4px`, `2 = 8px`, `3 = 12px`, `4 = 16px`, `5 = 20px`, `6 = 24px`, `8 = 32px`, `10 = 40px`, `12 = 48px`, `16 = 64px`.

| Context                     | Value                                            |
| --------------------------- | ------------------------------------------------ |
| Inline gap (icon and label) | `gap-2`                                          |
| Form field gap              | `gap-4`                                          |
| Card padding                | `p-4` (compact) or `p-6` (default)               |
| Table cell padding          | `px-4 py-3` (comfortable), `px-3 py-2` (compact) |
| Section gap                 | `gap-6` to `gap-8`                               |
| Page padding                | `px-4 md:px-6 lg:px-8`                           |

### 5.2 Radius

Corners are tight, like printed forms. `--radius` is 6px.

| Token          | Value  | Use                         |
| -------------- | ------ | --------------------------- |
| `rounded-sm`   | 4px    | Badges, canary highlights   |
| `rounded-md`   | 6px    | Buttons, inputs, selects    |
| `rounded-lg`   | 8px    | Cards, panels, the ticket   |
| `rounded-xl`   | 12px   | Modals, large containers    |
| `rounded-full` | 9999px | Avatars, status dots, pills |

### 5.3 Elevation

| Level | Token           | Use                           |
| ----- | --------------- | ----------------------------- |
| 0     | none + `border` | Cards in lists and tables     |
| 1     | `shadow-sm`     | Raised cards, sticky headers  |
| 2     | `shadow-md`     | Dropdowns, popovers, tooltips |
| 3     | `shadow-lg`     | Modals, command palette       |

In dark mode, rely more on surface color steps (`surface` to `surface-elevated`) and borders than on shadows.

### 5.4 App layout

```
+--------------------------------------------------------------+
| Topbar (h-14): search, create ticket, theme, alerts, user     |
+-----------+------------------------------+-------------------+
| Sidebar   | Main content                 | Detail panel      |
| w-60      | queue / list / dashboard     | 20rem, on tickets |
|           |                              | ticket details,   |
|           |                              | customer info     |
+-----------+------------------------------+-------------------+
```

- Sidebar: `bg-surface`, `border-r`, shown from `lg` up.
- Ticket view: conversation thread in the center, customer and ticket properties in the right panel.
- Breakpoints follow Tailwind defaults: `sm 640`, `md 768`, `lg 1024`, `xl 1280`, `2xl 1536`.
- Below `lg`: the sidebar becomes a slide-over drawer, and the detail panel moves under the conversation.

---

## 6. Iconography

- Library: **lucide-react**.
- Sizes: `h-4 w-4` (inline, buttons), `h-5 w-5` (nav, headers), `h-6 w-6` (empty states).
- Stroke width: default (2). Do not mix icon libraries.
- Icon-only buttons must have an `aria-label`.

---

## 7. Components

### 7.1 Button

| Variant   | Classes                                                                              |
| --------- | ------------------------------------------------------------------------------------ |
| Primary   | `bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active` |
| Secondary | `bg-surface text-foreground border border-border-strong hover:bg-surface-muted`      |
| Ghost     | `text-muted-foreground hover:bg-surface-muted hover:text-foreground`                 |
| Danger    | `bg-danger text-white hover:opacity-90`                                              |
| Link      | `text-primary hover:underline underline-offset-4`                                    |

| Size         | Classes                          |
| ------------ | -------------------------------- |
| sm           | `h-8 px-3 text-sm rounded-md`    |
| md (default) | `h-9 px-4 text-sm rounded-md`    |
| lg           | `h-11 px-5 text-base rounded-md` |

Base: `inline-flex items-center justify-center gap-2 font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none`.
Loading state: disable the button and change its label ("Sending…").
One primary button per view region.

### 7.2 Input, textarea, select

```
h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-sm
placeholder:text-muted-foreground
focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-primary
disabled:bg-surface-muted disabled:text-subtle-foreground
aria-[invalid=true]:border-danger
```

- Labels sit above fields (`text-sm font-medium`), helper text below (`text-[13px] text-muted-foreground`).
- Error text uses `text-danger` and says what is wrong, never color alone.
- The staff reply composer has a textarea, attachments, an internal note toggle and **Draft with AI**. The customer's has a textarea and attachments. Replies are plain text.

### 7.3 Badge

Base: `inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium`.

Soft badges use the semantic color at low opacity over the matching subtle background. Example for status:

```tsx
const statusStyles = {
  open: "text-status-open bg-info-subtle",
  in_progress: "text-status-progress bg-primary-subtle",
  pending: "text-status-pending bg-warning-subtle",
  on_hold: "text-status-hold bg-surface-muted",
  resolved: "text-status-resolved bg-success-subtle",
  closed: "text-status-closed bg-surface-muted",
} as const;
```

Always render: dot or icon + label (`Open`, `In progress`, `Pending`, `On hold`, `Resolved`, `Closed`).

### 7.4 Card

`rounded-lg border border-border bg-surface shadow-sm` with `p-4` or `p-6`.
Interactive cards add `hover:border-border-strong hover:shadow-md transition`.

### 7.5 Ticket row (queue list)

| Element   | Style                                                                             |
| --------- | --------------------------------------------------------------------------------- |
| Container | `flex items-center gap-4 px-4 py-3 border-b border-border hover:bg-surface-muted` |
| Selected  | `bg-primary-subtle` with a 2px left border in `primary`                           |
| Unread    | Subject in `font-semibold`, small `primary` dot at the left                       |
| Ticket ID | `font-mono text-[13px] text-muted-foreground`                                     |
| Subject   | `text-sm font-medium text-foreground truncate`                                    |
| Preview   | `text-[13px] text-muted-foreground truncate`                                      |
| Meta      | Status badge, priority icon, assignee avatar, relative time, SLA timer            |

Row order of importance: priority, subject, status, SLA, assignee, time.

### 7.6 Data table

- Header: `bg-surface-muted text-xs font-semibold text-muted-foreground`, sentence case (§4).
- Rows: `border-b border-border`, hover `bg-surface-muted`.
- Users and Team are searchable and paged. Less important columns are hidden on small screens.
- Not built: sortable columns, bulk actions, a density toggle.

### 7.7 Conversation thread

| Message type     | Style                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------ |
| Customer message | `bg-surface border border-border rounded-lg`, avatar left                                                    |
| Agent reply      | `bg-primary-subtle border border-transparent rounded-lg`                                                     |
| Internal note    | `bg-warning-subtle border border-dashed border-warning/40`, with a `Lock` icon and the label "Internal note" |
| System event     | Centered, `text-xs text-muted-foreground` with a thin divider (for example, "Status changed to Pending")     |

Internal notes must be unmistakable. Never rely on color alone, always include the label and icon.

### 7.8 Sidebar navigation

- Item: `h-9 px-3 rounded-md text-sm text-muted-foreground hover:bg-surface-muted hover:text-foreground`.
- Active: `bg-primary-subtle text-primary font-medium`.
- `Unanswered` shows a count pill in `danger`, hidden when the queue is empty.
- Staff: Dashboard; Unanswered, Answered, All tickets; Team, Users, Custom domain, AI, Workspace activity (owners and admins only); My activity, Notifications, Profile & settings.
- Customers: My tickets, Answered, My activity, Notifications; Profile & settings.
- Platform console: Overview, Organisations, Messages, Staff and Platform activity (admins only), My activity.

### 7.9 Avatar

Sizes `h-6`, `h-8`, `h-10`. Fallback initials on `primary-subtle` with `text-primary`. Customers use a neutral fill (`surface-muted`). The optional dot is `success` or `subtle-foreground` with a 2px `surface` ring. On the Team page it shows whether the account is active or suspended; there is no live presence.

### 7.10 Modal, drawer, popover

- Overlay: `bg-black/50` in both themes.
- Panel: `bg-surface-elevated rounded-xl shadow-lg border border-border`.
- Trap focus, close on `Esc`, return focus to the trigger.
- Destructive confirmations use a danger button and explicit wording ("Delete ticket", not "OK").

### 7.11 Toast

Bottom-right, `bg-surface-elevated border border-border shadow-md rounded-lg`, with a leading semantic icon. Auto-dismiss in 5s unless `persistent` is set. The region is `aria-live="polite"`; error toasts use `role="alert"`.

### 7.12 Empty, loading, and error states

- **Empty:** icon (`h-6 w-6`, muted), H3 title, one line of help text, one primary action. Example: "No tickets in this queue. New tickets will show up here."
- **Loading:** skeletons (`bg-surface-muted animate-pulse rounded-md`) that match the final layout. No full-page spinners.
- **Error:** `danger-subtle` banner with a clear message and a retry action.

### 7.13 Filters and search

- Filter chips: `rounded-full border border-border-strong`, active `bg-primary-subtle border-primary text-primary`.
- The topbar search opens the ticket list with `?q=`. The list's search box and chips filter the tickets on the current page.
- Not built: tabs, a command palette.

---

## 8. Motion

| Token | Value                                  | Use                        |
| ----- | -------------------------------------- | -------------------------- |
| Fast  | 100 to 150ms, `ease-out`               | Hover, focus, button press |
| Base  | 200ms, `ease-out`                      | Dropdowns, tabs, toggles   |
| Slow  | 300ms, `cubic-bezier(0.16, 1, 0.3, 1)` | Drawers, modals            |

- Animate opacity and transform only. Avoid animating layout properties.
- The marketing site has **one** orchestrated moment: on the home page, the AI triage suggestion arrives on the hero ticket (`.suggest-in`) and the safety-rule note is highlighted in canary (`.highlight-sweep`). Don't add entrance animations to other sections.
- Respect reduced motion:

```css
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

---

## 9. Accessibility checklist

- [ ] Text contrast meets 4.5:1, UI components meet 3:1, in both themes.
- [ ] Every interactive element has a visible `:focus-visible` ring.
- [ ] Full keyboard navigation for queue, ticket actions, modals, and menus.
- [ ] Status, priority, and SLA are never conveyed by color alone.
- [ ] Icon-only buttons have `aria-label`.
- [ ] Forms have associated labels and `aria-describedby` for errors.
- [ ] Live regions for new tickets, toasts, and real-time updates.
- [ ] Touch targets are at least 40x40px on mobile.
- [ ] Layout works at 200% zoom and 320px width.

---

## 10. Content and tone

- Voice: clear, warm, and efficient. Support staff are busy, customers are often frustrated.
- Buttons use verbs: "Create ticket", "Assign to me", "Send reply", "Mark as resolved".
- Errors say what happened and what to do next. No blame, no jargon.
- Use sentence case everywhere (not Title Case), except product names.
- Dates: relative for recent ("5 min ago"), absolute on hover and for items older than 7 days.
- Ticket ID format: `HND-1042`.

---

## 11. Do and don't

**Do**

- Use semantic tokens (`bg-surface`, `text-muted-foreground`) so both themes work automatically.
- Keep one primary action per screen region.
- Reserve `danger` for destructive or urgent states only.
- Test every new component in light and dark before merging.

**Don't**

- Hardcode hex values or Tailwind palette colors (`bg-slate-900`) in components.
- Use `dark:` overrides for colors already covered by tokens.
- Use pure `#000` backgrounds or pure `#FFF` text in dark mode.
- Stack more than three badge colors in one row.
- Use the canary accent for large surfaces, or for anything but AI suggestions and highlights.

---

## 12. File structure

```
app/
  globals.css            # tokens + theme
  layout.tsx
components/
  theme-provider.tsx
  theme-toggle.tsx
  ui/                    # button, input, card, avatar (and Badge), dialog, toast, sla, pagination...
  tickets/               # ticket-list, ticket-row, ticket-thread, status-badges, attachments
  layout/                # dashboard-shell (topbar), sidebar, notifications, site-chrome
  marketing/ admin/ platform/ auth/ ...
lib/
  cn.ts                  # joins class names; no dependencies
  theme-script.ts        # no-flash theme script
  ticket-config.ts       # status and priority maps (labels, icons, token names)
designsystem.md
```

---

## 13. Changelog

| Version | Date       | Notes                                                                 |
| ------- | ---------- | --------------------------------------------------------------------- |
| 0.1.0   | 2026-10-05 | Initial design system: tokens, light and dark themes, core components |
| 0.2.0   | 2026-12-18 | Carbon-copy direction: ink-blue and canary palette, Archivo with width axis replaces Geist, ticket-stub logo, tighter radius, sentence-case labels; marketing site rewritten to match shipped features |
| 0.2.1   | 2026-12-31 | Document corrected to match the app: own theme provider, SLA bands, navigation, search; patterns that were never built are marked or removed |

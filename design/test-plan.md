# Open UI test work

What the automated tests do not cover in the interface yet. What they do cover,
and how to run it, is in [`docs/testing.md`](../docs/testing.md): Playwright
already drives sign-in, tickets, attachments, roles, invitations, the platform
console, custom domains, emails and the 404 pages.

## Accessibility

- An automated scan (for example axe-core through Playwright) of the home page,
  sign-in, sign-up and forgot password, the staff dashboard, the ticket list, a
  ticket, and Users, in light and dark.
- Dialogs: focus moves in on open, Tab stays inside, Esc closes, and focus
  returns to the trigger.
- Mobile navigation: opens from the menu button, closes from the overlay, the
  close button and Esc, and locks scrolling behind it.
- Theme and notification menus: close on Esc and on a click outside.
- Keyboard only: ticket list filters, search, and the reply composer.
- Icon-only buttons have accessible names, and toasts are announced.

## Components

There are no component tests. The ones worth adding first:

- `ConfirmDialog`: opens, cancels, and runs the action only on confirm.
- `ToastProvider` / `useToast`: shows, dismisses, and keeps persistent toasts.
- `ComponentErrorBoundary`: shows its fallback when a child throws.

## Layout

- No visual regression tests: light and dark, and widths below `lg`, are checked
  by hand.

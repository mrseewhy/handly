"use client";

import Script from "next/script";
import { useEffect, useImperativeHandle, useRef, type Ref } from "react";

/**
 * Cloudflare Turnstile widget (lib/turnstile/verify.ts), rendered explicitly
 * so this form keeps its own widget id and can reset its single-use token
 * after each submission attempt. Inside a <form>, Turnstile also adds the
 * token as a hidden `cf-turnstile-response` field.
 */

type WidgetId = string;
type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    },
  ) => WidgetId;
  reset: (widgetId: WidgetId) => void;
  remove: (widgetId: WidgetId) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export interface TurnstileHandle {
  /** Clears the spent token and asks for a new one. Call after every attempt. */
  reset: () => void;
}

export function TurnstileWidget({
  siteKey,
  action,
  onToken,
  ref,
}: {
  siteKey: string;
  action: "register" | "signup";
  /** Receives the token, or "" when it expires, fails or is reset. */
  onToken: (token: string) => void;
  ref?: Ref<TurnstileHandle>;
}) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<WidgetId | null>(null);
  // The latest callback, so the widget never calls a stale one.
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  function render() {
    if (!container.current || widgetId.current !== null || !window.turnstile) return;
    widgetId.current = window.turnstile.render(container.current, {
      sitekey: siteKey,
      action,
      callback: (token) => onTokenRef.current(token),
      "expired-callback": () => onTokenRef.current(""),
      "error-callback": () => onTokenRef.current(""),
    });
  }

  useImperativeHandle(ref, () => ({
    reset() {
      onTokenRef.current("");
      if (widgetId.current !== null) window.turnstile?.reset(widgetId.current);
    },
  }));

  // The script may already be loaded (client-side navigation): render now.
  useEffect(() => {
    render();
    return () => {
      if (widgetId.current !== null) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- render once per mount
  }, []);

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={render}
      />
      <div ref={container} className="min-h-[65px]" data-testid="turnstile" />
    </>
  );
}

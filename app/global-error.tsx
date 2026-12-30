"use client";

import { useEffect } from "react";

/**
 * Last resort: the root layout itself failed, so nothing it provides (styles,
 * fonts, theme) can be relied on. Everything here is inline.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#f4f5f7",
          color: "#161d45",
          fontFamily: "system-ui, sans-serif",
          textAlign: "center",
        }}
      >
        <title>Handly</title>
        <main style={{ maxWidth: 420, padding: 24 }}>
          <h1 style={{ fontSize: 28, margin: 0 }}>Handly didn&apos;t load</h1>
          <p style={{ color: "#4f5677", lineHeight: 1.6 }}>Something went wrong on our side. Try again in a moment.</p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              padding: "10px 18px",
              border: 0,
              borderRadius: 6,
              background: "#24358f",
              color: "#ffffff",
              fontSize: 15,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}

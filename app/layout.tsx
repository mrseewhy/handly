import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { HydrationMarker } from "@/components/hydration-marker";
import { ThemeProvider } from "@/components/theme-provider";
import { ToastProvider } from "@/components/ui/toast";
import { themeScript } from "@/lib/theme-script";
import "./globals.css";

// One family, three widths: wide for headlines, normal for reading,
// condensed for ticket numbers (designsystem.md §4).
const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  axes: ["wdth"],
});

export const metadata: Metadata = {
  title: "Handly",
  description:
    "A help desk for your company at its own address: tickets, SLA timers, and AI triage and reply drafts that an agent always approves.",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Applies the stored theme before first paint (see lib/theme-script.ts).
            Rendered server-side: React 19.2 refuses client-rendered scripts. */}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className={archivo.variable}>
        <ThemeProvider>
          <ToastProvider>{children}</ToastProvider>
          <HydrationMarker />
        </ThemeProvider>
      </body>
    </html>
  );
}

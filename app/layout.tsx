import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "../client/src/styles.css";

export const metadata: Metadata = {
  title: "Astro Guilds",
  description: "Gioco di strategia galattica a turni per 2–5 giocatori.",
};

export const viewport: Viewport = { themeColor: "#0b1019" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="it"><body>{children}</body></html>;
}

import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";
import { THEME_STORAGE_KEY } from "@/lib/theme";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "ChessLens — Game Review",
  description: "Review partai catur dengan Stockfish: klasifikasi langkah ala Chess.com, grafik evaluasi, dan analisis per fase.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#101319" },
    { media: "(prefers-color-scheme: light)", color: "#eceff4" },
  ],
};

/**
 * Runs before paint so the saved theme (or, with none saved, the system's)
 * is already on <html> when the page first draws — no flash of the wrong
 * theme. It also adds the address-bar color tag lib/theme.ts keeps in sync.
 */
const themeInitScript = `
(function () {
  try {
    var saved = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
    var dark = saved === "dark" || (saved !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    var root = document.documentElement;
    root.classList.toggle("dark", dark);
    root.setAttribute("data-theme", dark ? "dark" : "light");
    var meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.setAttribute("data-chesslens", "");
    meta.content = dark ? "#101319" : "#eceff4";
    document.head.prepend(meta);
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={manrope.variable} suppressHydrationWarning>
      <head>
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}

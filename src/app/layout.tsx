import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";
import { DEFAULT_THEME, THEME_COLOR, THEME_STORAGE_KEY } from "@/lib/theme";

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
  themeColor: THEME_COLOR[DEFAULT_THEME],
};

/**
 * Runs before paint so the saved theme (or, with none saved, the default Neo
 * theme) is already on <html> when the page first draws — no flash of the
 * wrong theme. It also adds the address-bar color tag lib/theme.ts keeps in sync.
 */
const themeInitScript = `
(function () {
  try {
    var colors = ${JSON.stringify(THEME_COLOR)};
    var saved = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
    var theme = saved !== null && Object.prototype.hasOwnProperty.call(colors, saved) ? saved : ${JSON.stringify(DEFAULT_THEME)};
    var root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.setAttribute("data-theme", theme);
    var meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.setAttribute("data-chesslens", "");
    meta.content = colors[theme];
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
    <html lang="id" className={manrope.variable} data-theme={DEFAULT_THEME} suppressHydrationWarning>
      <head>
        {/* eslint-disable-next-line @next/next/no-sync-scripts */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}

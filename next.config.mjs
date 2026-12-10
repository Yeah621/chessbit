/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  // The Stockfish engine (public/engine/stockfish-19-*.js + .wasm) is loaded at
  // runtime as a classic Web Worker via `new Worker('/engine/<file>')`.
  // It is never imported through the module graph, so it needs no webpack,
  // Turbopack, or asset-loader configuration here — it's just a static file.

  // The multi-threaded Stockfish builds need SharedArrayBuffer, which browsers
  // only give to a cross-origin-isolated page. These two headers turn that on
  // (check `crossOriginIsolated` in the console). Without them the "Multi"
  // choice in the settings menu quietly falls back to "Single".
  //
  // COEP require-corp means everything the page loads from ANOTHER site must
  // allow it; this app serves its own pieces, sounds and fonts, and talks to
  // Chess.com / Lichess through CORS fetches, which is fine. If you add
  // cross-origin images or scripts and they stop loading, either host them
  // yourself or start the server with CHESSLENS_NO_ISOLATION=1 to drop the
  // headers (Multi is then unavailable).
  async headers() {
    if (process.env.CHESSLENS_NO_ISOLATION === "1") return [];
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
        ],
      },
    ];
  },
};

export default nextConfig;

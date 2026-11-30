/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  // The Stockfish engine (public/engine/stockfish.js + .wasm) is loaded at
  // runtime as a classic Web Worker via `new Worker('/engine/stockfish.js')`.
  // It is never imported through the module graph, so it needs no webpack,
  // Turbopack, or asset-loader configuration here — it's just a static file.
};

export default nextConfig;

#!/usr/bin/env node
// scripts/copy-stockfish.mjs
//
// The `stockfish` npm package (nmrugg/Stockfish.js — the same build Chess.com
// uses) ships several builds of Stockfish 19:
//
//   stockfish-19-lite-single.js   Lite,  single-threaded  (~1.7 MB, needs nothing special)
//   stockfish-19-lite.js          Lite,  multi-threaded   (~1.6 MB, needs cross-origin isolation)
//   stockfish-19-single.js        Full,  single-threaded  (~94 MB)
//   stockfish-19.js               Full,  multi-threaded   (~94 MB, needs cross-origin isolation)
//   stockfish-19-asm.js           asm.js fallback, slow — never used here
//
// Every one of them is staged in public/engine/ and listed in manifest.json,
// so the person can pick Lite or Penuh and Single or Multi in the settings
// menu (see src/lib/engine/engine-build.ts, which also falls back to the
// nearest build that works). The `.js` file has its `.wasm` filename hardcoded
// inside it, so both are copied AS-IS (never renamed) and the manifest tells
// the client which filename to open. File names may carry a content hash in
// other versions of the package; nothing here depends on an exact name.
//
// manifest.json:
//   { "worker": <lite-single js>, "wasm": <lite-single wasm>,      // kept for older clients
//     "builds": { "lite-single": { "worker", "wasm" }, "lite-multi": {...}, "full-single": {...}, "full-multi": {...} } }
//
// Set STOCKFISH_BUILDS=lite to stage only the two Lite builds and skip the
// ~190 MB of Full ones (the settings menu then falls back to Lite).
//
// Runs automatically via the "postinstall" script in package.json.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  copyFileSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(__dirname, "..");
const pkgDir = join(repoRoot, "node_modules", "stockfish");
const outDir = join(repoRoot, "public", "engine");
const onlyLite = (process.env.STOCKFISH_BUILDS ?? "").toLowerCase() === "lite";

/** Recursively list every file under `dir`. */
function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

/**
 * Which build a file is, from its name alone: "lite-single", "lite-multi",
 * "full-single" or "full-multi"; null for anything that is not a usable
 * engine script (the asm.js fallback, chunk files, helper scripts).
 */
function classify(file) {
  const name = basename(file).toLowerCase();
  if (!/^stockfish-\d[\w.-]*\.js$/.test(name)) return null; // "stockfish-19…": a versioned build, not a stray stockfish.js
  if (name.includes("asm") || name.includes("part-") || name.includes("worker")) return null;
  const strength = name.includes("lite") ? "lite" : "full";
  const threading = name.includes("single") ? "single" : "multi";
  return `${strength}-${threading}`;
}

/** Of several files for the same build, prefer one in bin/ and the shortest path. */
function better(a, b) {
  const inBin = (f) => (f.split(/[\\/]/).includes("bin") ? 0 : 1);
  return inBin(a) - inBin(b) || a.length - b.length;
}

/** The `.wasm` a build's script loads: the filename written inside it, found next to it or anywhere in the package. */
function wasmFor(jsFile, allFiles) {
  // Stockfish 19.0.1 loads "<its own script name>.wasm" (it swaps .js for .wasm),
  // so the sibling with the same stem is the right file. Check that first.
  const sibling = jsFile.replace(/\.js$/i, ".wasm");
  if (existsSync(sibling)) return sibling;
  try {
    const ref = readFileSync(jsFile, "utf8").match(/[\w.-]+\.wasm/);
    if (ref) {
      const sameDir = join(dirname(jsFile), ref[0]);
      if (existsSync(sameDir)) return sameDir;
      return allFiles.find((f) => basename(f) === ref[0]) ?? null;
    }
  } catch {
    // Fall through: no wasm found for this build.
  }
  return null;
}

/** Chunk files of a split wasm that sit next to a build ("<stem>…part-N…"), if the package splits it. */
function partsFor(jsFile, allFiles) {
  const stem = basename(jsFile).replace(/\.js$/i, "");
  const dir = dirname(jsFile);
  return allFiles.filter((f) => dirname(f) === dir && basename(f).startsWith(stem) && basename(f).includes("part-"));
}

function main() {
  if (!existsSync(pkgDir)) {
    console.warn(
      "[copy-stockfish] node_modules/stockfish was not found, so no engine " +
        "files were staged into public/engine. This is expected if `npm " +
        "install` ran without network access. Run `npm install` again with " +
        "network access, which re-triggers this script."
    );
    return;
  }

  const allFiles = walk(pkgDir);
  const chosen = {};
  for (const f of allFiles) {
    const key = classify(f);
    if (key === null) continue;
    if (onlyLite && key.startsWith("full")) continue;
    if (!chosen[key] || better(f, chosen[key]) < 0) chosen[key] = f;
  }

  if (Object.keys(chosen).length === 0) {
    console.warn(
      "[copy-stockfish] Found node_modules/stockfish but no engine build " +
        "inside it — the package layout may have changed. Check " +
        "node_modules/stockfish manually and update classify() in this script."
    );
    return;
  }

  mkdirSync(outDir, { recursive: true });
  const copied = new Set();
  const copy = (file) => {
    const name = basename(file);
    if (copied.has(name)) return name;
    copyFileSync(file, join(outDir, name));
    copied.add(name);
    console.log(`[copy-stockfish] Copied ${name} -> public/engine/`);
    return name;
  };

  const builds = {};
  for (const key of ["lite-single", "lite-multi", "full-single", "full-multi"]) {
    const js = chosen[key];
    if (!js) continue;
    const wasm = wasmFor(js, allFiles);
    if (!wasm) {
      console.warn(`[copy-stockfish] ${basename(js)} has no matching .wasm next to it — skipping the ${key} build.`);
      continue;
    }
    builds[key] = { worker: copy(js), wasm: copy(wasm) };
    for (const part of partsFor(js, allFiles)) copy(part);
  }

  // Older clients read worker/wasm at the top level: the Lite single build,
  // or the nearest one if that is missing.
  const legacy = builds["lite-single"] ?? builds["full-single"] ?? Object.values(builds)[0] ?? null;
  if (!legacy) {
    console.warn("[copy-stockfish] No complete build (script + .wasm) was found — the engine will not be able to start.");
  }

  writeFileSync(
    join(outDir, "manifest.json"),
    JSON.stringify({ worker: legacy?.worker ?? null, wasm: legacy?.wasm ?? null, builds }, null, 2) + "\n"
  );
  console.log(`[copy-stockfish] Wrote public/engine/manifest.json (${Object.keys(builds).join(", ") || "no builds"})`);
}

main();

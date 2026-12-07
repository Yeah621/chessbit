/**
 * The move / capture sounds (the standard Lichess samples, in
 * public/sounds/). Decoded once into Web Audio buffers so playback is
 * instant even when the arrow keys are held down. Everything degrades to
 * silence: no AudioContext, a failed fetch or a blocked autoplay policy just
 * means no sound, never an error.
 *
 * Only the board makes sound. Pressing a button, tab or toggle is silent: the
 * synthesised "tick" that used to play under every control was removed.
 */

export type SoundKind = "move" | "capture";

const FILES: Record<SoundKind, string> = {
  move: "/sounds/move.mp3",
  capture: "/sounds/capture.mp3",
};

let context: AudioContext | null = null;
let loading: Promise<void> | null = null;
const buffers: Partial<Record<SoundKind, AudioBuffer>> = {};

function createContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

/**
 * Creates the audio context and loads both samples. Browsers only allow audio
 * after a user gesture, so callers run this from the first pointer / key press.
 */
export function prepareSound(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    try {
      const ctx = createContext();
      if (!ctx) return;
      context = ctx;
      await Promise.all(
        (Object.keys(FILES) as SoundKind[]).map(async (kind) => {
          const response = await fetch(FILES[kind]);
          if (!response.ok) return;
          buffers[kind] = await ctx.decodeAudioData(await response.arrayBuffer());
        })
      );
    } catch {
      // Sound is a nicety; leave it silent.
    }
  })();
  return loading;
}

export function playSound(kind: SoundKind): void {
  const ctx = context;
  const buffer = buffers[kind];
  if (!ctx || !buffer) return;
  if (ctx.state === "suspended") void ctx.resume();
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start();
}

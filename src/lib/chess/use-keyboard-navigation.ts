"use client";

import { useEffect } from "react";
import { isPlayLocked } from "@/lib/play/play-store";
import { useGameStore } from "./game-store";
import { stopPlayback, togglePlayback } from "./playback";

/**
 * True when the currently focused element is a text-editing or
 * already-arrow-key-aware control (an `<input>` of any type — including a
 * range slider, which has its own native Left/Right/Home/End behavior — a
 * `<textarea>`, a `<select>`, or anything contentEditable). Arrow keys and
 * Home/End need to keep their normal meaning there (moving a caret,
 * editing a pasted PGN/FEN, dragging the board-size slider) rather than
 * being hijacked for move navigation.
 */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

/**
 * Global keyboard shortcuts for stepping through the loaded game — ← / →
 * for the previous/next move, Home / End to jump to the start/end, the
 * same scheme Lichess and chess.com both use for game review. Mounted
 * once at the workspace root so it works regardless of which panel has
 * focus, except while the person is actually typing or operating another
 * control with its own arrow-key behavior (see isTypingTarget above).
 * F flips the board and Space starts / stops auto-play. Esc leaves an open
 * "what if" line. Modified combos (Cmd/Ctrl/Alt+Arrow — browser/OS history navigation,
 * word-jump, etc.) are left alone rather than intercepted.
 */
export function useKeyboardNavigation() {
  const stepBackward = useGameStore((s) => s.stepBackward);
  const stepForward = useGameStore((s) => s.stepForward);
  const goToStart = useGameStore((s) => s.goToStart);
  const goToEnd = useGameStore((s) => s.goToEnd);
  const exitVariation = useGameStore((s) => s.exitVariation);
  const flipBoard = useGameStore((s) => s.flipBoard);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isTypingTarget(event.target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // While a dialog (the import sheet) is open the board behind it is not
      // the thing being operated.
      if (document.querySelector('[role="dialog"]')) return;
      // In a game against the engine the arrows, Home/End, Space and Esc do nothing; only F (flip) is left.
      if (isPlayLocked() && event.key !== "f" && event.key !== "F") return;

      switch (event.key) {
        case "ArrowLeft":
          event.preventDefault();
          stopPlayback();
          stepBackward();
          break;
        case "ArrowRight":
          event.preventDefault();
          stopPlayback();
          stepForward();
          break;
        case "Home":
          event.preventDefault();
          stopPlayback();
          goToStart();
          break;
        case "End":
          event.preventDefault();
          stopPlayback();
          goToEnd();
          break;
        case "f":
        case "F":
          event.preventDefault();
          flipBoard();
          break;
        case " ":
          // A focused button keeps its own Space = press behavior.
          if (event.target instanceof HTMLElement && event.target.closest("button, a, [role='tab']")) break;
          event.preventDefault();
          togglePlayback();
          break;
        case "Escape":
          // Back from a "what if" line to the game. Does nothing (and so does
          // not swallow the key from dialogs) when no line is open.
          if (useGameStore.getState().variation) {
            event.preventDefault();
            // A line the engine suggested is played automatically; leaving it must not leave auto-play running on through the game.
            stopPlayback();
            exitVariation();
          }
          break;
        default:
          break;
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [stepBackward, stepForward, goToStart, goToEnd, exitVariation, flipBoard]);
}

"use client";

import { useEffect } from "react";
import { useGameStore } from "./game-store";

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
 * Modified combos (Cmd/Ctrl/Alt+Arrow — browser/OS history navigation,
 * word-jump, etc.) are left alone rather than intercepted.
 */
export function useKeyboardNavigation() {
  const stepBackward = useGameStore((s) => s.stepBackward);
  const stepForward = useGameStore((s) => s.stepForward);
  const goToStart = useGameStore((s) => s.goToStart);
  const goToEnd = useGameStore((s) => s.goToEnd);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isTypingTarget(event.target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      switch (event.key) {
        case "ArrowLeft":
          event.preventDefault();
          stepBackward();
          break;
        case "ArrowRight":
          event.preventDefault();
          stepForward();
          break;
        case "Home":
          event.preventDefault();
          goToStart();
          break;
        case "End":
          event.preventDefault();
          goToEnd();
          break;
        default:
          break;
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [stepBackward, stepForward, goToStart, goToEnd]);
}

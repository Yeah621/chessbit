"use client";

import { useState } from "react";
import { Loader2, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useGameStore } from "@/lib/chess/game-store";
import { cn } from "@/lib/utils";
import type { ImportedGame } from "@/lib/import/types";

type Platform = "chesscom" | "lichess";

function formatDate(endTime: number | null): string {
  if (endTime === null) return "";
  return new Date(endTime * 1000).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function resultLabel(result: string, white: string, black: string): string {
  if (result === "1-0") return `${white} won`;
  if (result === "0-1") return `${black} won`;
  if (result === "1/2-1/2") return "Draw";
  return "Unfinished";
}

export function ImportPanel({ onLoaded }: { onLoaded?: () => void }) {
  const loadPgn = useGameStore((s) => s.loadPgn);
  const [platform, setPlatform] = useState<Platform>("chesscom");
  const [username, setUsername] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "error" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const [games, setGames] = useState<ImportedGame[]>([]);

  async function handleFetch() {
    const trimmed = username.trim();
    if (!trimmed) {
      setStatus("error");
      setError("Enter a username first.");
      return;
    }
    setStatus("loading");
    setError(null);
    setGames([]);

    try {
      const res = await fetch(`/api/import/${platform}?username=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof data?.error === "string" ? data.error : `Request failed (${res.status}).`
        );
      }
      const fetched = Array.isArray(data.games) ? (data.games as ImportedGame[]) : [];
      setGames(fetched);
      setStatus("done");
      if (fetched.length === 0) {
        setError("No recent games found for that player.");
      }
    } catch (err) {
      setStatus("error");
      setError(
        err instanceof Error
          ? `${err.message} (this can also mean the app can't reach ${
              platform === "chesscom" ? "Chess.com" : "Lichess"
            } from this network)`
          : "Something went wrong."
      );
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1 rounded-full bg-[var(--bg-elevated-2)] p-1">
        {(
          [
            ["chesscom", "Chess.com"],
            ["lichess", "Lichess"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            onClick={() => setPlatform(value)}
            className={cn(
              "flex-1 rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
              platform === value
                ? "bg-[var(--accent)] text-[var(--accent-ink)]"
                : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <Input
          value={username}
          onChange={(event) => setUsername(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && handleFetch()}
          placeholder="Username"
          className="font-sans"
        />
        <Button size="default" onClick={handleFetch} disabled={status === "loading"}>
          {status === "loading" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Search className="size-4" />
          )}
          Fetch
        </Button>
      </div>

      {status === "error" && error && (
        <p className="rounded-xl px-3 py-2 text-xs" style={{ color: "var(--danger)", backgroundColor: "var(--danger-soft)" }}>
          {error}
        </p>
      )}

      {games.length > 0 && (
        <div className="thin-scrollbar flex max-h-64 flex-col gap-1.5 overflow-y-auto">
          {games.map((game) => (
            <button
              key={game.id}
              onClick={() => {
                loadPgn(game.pgn);
                onLoaded?.();
              }}
              className="rounded-xl border border-[var(--border)] px-3.5 py-2.5 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
            >
              <div className="text-sm font-medium">
                {game.white}
                {game.whiteRating ? ` (${game.whiteRating})` : ""} vs {game.black}
                {game.blackRating ? ` (${game.blackRating})` : ""}
              </div>
              <div className="flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                <span>{resultLabel(game.result, game.white, game.black)}</span>
                {game.timeClass && <span>&middot; {game.timeClass}</span>}
                {game.endTime && <span>&middot; {formatDate(game.endTime)}</span>}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

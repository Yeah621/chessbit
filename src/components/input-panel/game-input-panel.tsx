"use client";

import { useState } from "react";
import { Upload } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useGameStore } from "@/lib/chess/game-store";
import { sampleGames } from "@/lib/chess/sample-games";
import { ImportPanel } from "./import-panel";

interface GameLoadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function GameLoadDialog({ open, onOpenChange }: GameLoadDialogProps) {
  const [pgnText, setPgnText] = useState("");
  const [fenText, setFenText] = useState("");
  const [activeTab, setActiveTab] = useState("pgn");
  const loadPgn = useGameStore((s) => s.loadPgn);
  const loadFen = useGameStore((s) => s.loadFen);
  const loadSample = useGameStore((s) => s.loadSample);
  const loadError = useGameStore((s) => s.loadError);
  const clearError = useGameStore((s) => s.clearError);

  function submitPgn() {
    loadPgn(pgnText);
    if (!useGameStore.getState().loadError) {
      setPgnText("");
      onOpenChange(false);
    }
  }

  function submitFen() {
    loadFen(fenText);
    if (!useGameStore.getState().loadError) {
      setFenText("");
      onOpenChange(false);
    }
  }

  function pickSample(id: string) {
    loadSample(id);
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        clearError();
        onOpenChange(next);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Load a game</DialogTitle>
          <DialogDescription>Paste a PGN or FEN, pick a sample, or import from your account.</DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(next) => {
            clearError();
            setActiveTab(next);
          }}
        >
          <TabsList className="w-full">
            <TabsTrigger value="pgn" className="flex-1">
              PGN
            </TabsTrigger>
            <TabsTrigger value="fen" className="flex-1">
              FEN
            </TabsTrigger>
            <TabsTrigger value="samples" className="flex-1">
              Samples
            </TabsTrigger>
            <TabsTrigger value="import" className="flex-1">
              Import
            </TabsTrigger>
          </TabsList>

          <TabsContent value="pgn" className="flex flex-col gap-3">
            <Textarea
              value={pgnText}
              onChange={(e) => setPgnText(e.target.value)}
              placeholder={'[Event "Casual game"]\n1. e4 e5 2. Nf3 Nc6 ...'}
              rows={8}
            />
            <Button onClick={submitPgn} disabled={!pgnText.trim()}>
              Load PGN
            </Button>
          </TabsContent>

          <TabsContent value="fen" className="flex flex-col gap-3">
            <Input
              value={fenText}
              onChange={(e) => setFenText(e.target.value)}
              placeholder="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
              className="font-mono text-xs"
            />
            <Button onClick={submitFen} disabled={!fenText.trim()}>
              Load FEN
            </Button>
          </TabsContent>

          <TabsContent value="samples" className="flex flex-col gap-2">
            {sampleGames.map((game) => (
              <button
                key={game.id}
                onClick={() => pickSample(game.id)}
                className="rounded-xl border border-[var(--border)] px-3.5 py-2.5 text-left transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
              >
                <div className="text-sm font-medium">{game.label}</div>
                <div className="text-xs text-[var(--ink-muted)]">{game.subtitle}</div>
              </button>
            ))}
          </TabsContent>

          <TabsContent value="import">
            <ImportPanel onLoaded={() => onOpenChange(false)} />
          </TabsContent>
        </Tabs>

        {loadError && (
          <p
            className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs"
            style={{ color: "var(--danger)", backgroundColor: "var(--danger-soft)" }}
          >
            <Upload className="size-3.5 shrink-0" />
            {loadError}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

"use client";

import { useEffect } from "react";

import { Button } from "@/components/ui/button";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // eslint-disable-next-line no-console
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h2 className="font-display text-xl font-medium">Something went wrong</h2>
      <p className="max-w-sm text-sm text-[var(--ink-muted)]">
        {error.message || "An unexpected error occurred while rendering the app."}
      </p>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}

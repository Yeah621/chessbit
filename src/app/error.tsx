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
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h2 className="text-xl font-extrabold">Terjadi kesalahan</h2>
      <p className="max-w-sm text-sm text-[var(--mu)]">
        {error.message || "Terjadi galat tak terduga saat menampilkan aplikasi."}
      </p>
      <Button onClick={reset}>Coba lagi</Button>
    </div>
  );
}

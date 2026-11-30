"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Save } from "@boxicons/react";
import { Button } from "@/components/ui/button";

interface StickySaveBarProps {
  visible: boolean;
  saving: boolean;
  onSave: () => void;
  label?: string;
}

export function StickySaveBar({
  visible,
  saving,
  onSave,
  label = "Salvar alterações",
}: StickySaveBarProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || !visible) return null;

  return createPortal(
    <div
      role="region"
      aria-live="polite"
      aria-label="Barra de salvamento"
      className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2rem)] max-w-md animate-in fade-in slide-in-from-bottom-3 duration-200"
    >
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card/95 backdrop-blur-md px-4 py-3 shadow-2xl">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="h-2.5 w-2.5 rounded-full bg-amber-500 shrink-0 animate-pulse"
            aria-hidden="true"
          />
          <span className="text-xs sm:text-sm font-medium text-foreground truncate">
            Alterações não salvas
          </span>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={onSave}
          disabled={saving}
          className="rounded-xl h-9 px-4 text-xs font-semibold shrink-0 gap-1.5"
        >
          <Save className="h-4 w-4" />
          {saving ? "Salvando..." : label}
        </Button>
      </div>
    </div>,
    document.body,
  );
}

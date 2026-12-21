import { useCallback } from "react";
import { useLunaStore } from "@/hooks/use-luna-store";
import type { CreationKind } from "@/lib/types";

export type StartMode = "mission" | "ugc" | "thumbnail";

/**
 * Ouvre Luna depuis le site vitrine :
 *  - transmet la demande au bon outil (Agent Luna ou Créations),
 *  - redirige directement si la session est active, sinon ouvre la connexion.
 */
export function useStartLuna() {
  const start = useCallback((mode: StartMode, prompt = "") => {
    const state = useLunaStore.getState();
    const text = prompt.trim();
    if (mode === "mission") {
      state.setCreationsSeed(null);
      state.setMissionSeed(text || null);
    } else {
      state.setMissionSeed(null);
      state.setCreationsSeed({
        prompt: text,
        kind: mode as CreationKind,
      });
    }
    if (state.user) {
      state.setView(mode === "mission" ? "mission" : "creations");
    } else {
      state.setAuthDialogOpen(true);
    }
  }, []);
  return { start };
}

export function useOpenAuth() {
  const open = useLunaStore((s) => s.setAuthDialogOpen);
  return useCallback(() => open(true), [open]);
}

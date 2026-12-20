
/**
 * Indicateur compact du modèle Luna actif, affiché dans les assistants.
 */
import { apiFetch } from "@/lib/api-client";
import { useState } from "react";
import { Cpu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ModelPickerDialog } from "@/components/luna/model-picker-dialog";
import { useLunaStore } from "@/hooks/use-luna-store";
import { toast } from "sonner";
import { BUILTIN_MODELS, DEFAULT_BUILTIN_MODEL, type BuiltinModelId } from "@/lib/types";

export function ModelIndicator() {
  const user = useLunaStore((s) => s.user);
  const setUser = useLunaStore((s) => s.setUser);
  const [open, setOpen] = useState(false);

  if (!user) return null;

  const builtinModel = user.preferences.builtinModel ?? DEFAULT_BUILTIN_MODEL;
  const builtinLabel = BUILTIN_MODELS.find((m) => m.id === builtinModel)?.label ?? "Modèle intégré";

  const pickBuiltin = async (id: BuiltinModelId) => {
    const preferences = { ...user.preferences, builtinModel: id };
    try {
      const response = await apiFetch("/api/user/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preferences),
      });
      if (!response.ok) throw new Error();
      setUser({ ...user, preferences });
      toast.success(`Modèle Luna : ${BUILTIN_MODELS.find((m) => m.id === id)?.label}`);
    } catch {
      toast.error("Impossible d'enregistrer le modèle.");
    }
  };
  return (
    <>
      <TooltipProvider delayDuration={150}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setOpen(true)}
              className="ml-auto h-8 max-w-[240px] gap-1.5 border-zinc-700 bg-zinc-900/60 px-2.5 font-mono text-[11px] text-zinc-300 hover:border-violet-500/40 hover:bg-zinc-800 hover:text-violet-200"
              aria-label="Choisir le modèle IA"
            >
              <Cpu className="h-3.5 w-3.5 shrink-0 text-violet-400" aria-hidden="true" />
              <span className="truncate">{builtinLabel}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-[280px]">
            Modèle Luna actif : {builtinLabel} — cliquer pour changer
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <ModelPickerDialog
        open={open}
        onOpenChange={setOpen}
        builtinModel={builtinModel}
        onPickBuiltin={(id) => void pickBuiltin(id)}
      />
    </>
  );
}

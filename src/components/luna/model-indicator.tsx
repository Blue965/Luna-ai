/**
 * Bouton d'ouverture de la palette de modèles IA de Luna.
 * Affiche le logo de la marque et le nom du modèle actif.
 */
import { apiFetch } from "@/lib/api-client";
import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ModelBrandIcon } from "@/components/luna/model-brand-icon";
import { ModelPickerDialog } from "@/components/luna/model-picker-dialog";
import { useLunaStore } from "@/hooks/use-luna-store";
import { toast } from "sonner";
import {
  BUILTIN_MODELS,
  DEFAULT_BUILTIN_MODEL,
  type ModelBrand,
  type UserModelId,
} from "@/lib/types";
import {
  USER_PROVIDERS,
  byokModelLabel,
  parseByokModelId,
} from "@/lib/ai-providers";
import {
  chatgptModelLabel,
  getCachedChatGptModels,
  parseChatGptModelId,
  type ChatGptModelInfo,
} from "@/lib/chatgpt-models";
import { CHATGPT_STATUS_EVENT } from "@/lib/desktop-chatgpt";
import { isLunaDesktop } from "@/lib/desktop-bridge";

export function ModelIndicator() {
  const user = useLunaStore((s) => s.user);
  const setUser = useLunaStore((s) => s.setUser);
  const [open, setOpen] = useState(false);
  const [chatgptModels, setChatgptModels] = useState<ChatGptModelInfo[]>([]);

  useEffect(() => {
    const load = () => {
      setChatgptModels(isLunaDesktop() ? getCachedChatGptModels() : []);
    };
    load();
    window.addEventListener(CHATGPT_STATUS_EVENT, load);
    window.addEventListener("storage", load);
    return () => {
      window.removeEventListener(CHATGPT_STATUS_EVENT, load);
      window.removeEventListener("storage", load);
    };
  }, []);

  if (!user) return null;

  const selectedModel: UserModelId =
    user.preferences.builtinModel ?? DEFAULT_BUILTIN_MODEL;
  const builtin = BUILTIN_MODELS.find((model) => model.id === selectedModel);
  const byok = builtin ? null : parseByokModelId(selectedModel);
  const chatgpt = builtin || byok ? null : parseChatGptModelId(selectedModel);
  const currentModel: { id: UserModelId; label: string; brand: ModelBrand } | null =
    builtin
      ? { id: builtin.id, label: builtin.label, brand: builtin.brand }
      : byok
        ? {
            id: selectedModel,
            label: byokModelLabel(selectedModel),
            brand: USER_PROVIDERS[byok.provider].brand,
          }
        : chatgpt
          ? {
              id: selectedModel,
              label: chatgptModelLabel(selectedModel, chatgptModels),
              brand: "openai",
            }
          : null;
  if (!currentModel) return null;

  const pickBuiltin = async (id: UserModelId) => {
    const preferences = { ...user.preferences, builtinModel: id };
    try {
      const response = await apiFetch("/api/user/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preferences),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        toast.error(data?.error ?? "Impossible d'enregistrer le modèle.");
        return;
      }
      setUser({ ...user, preferences });
      const label =
        BUILTIN_MODELS.find((model) => model.id === id)?.label ??
        (parseChatGptModelId(id)
          ? chatgptModelLabel(id, chatgptModels)
          : byokModelLabel(id));
      toast.success(`Modèle Luna : ${label}`);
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
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(true)}
              className="ml-auto h-8 max-w-[240px] gap-1.5 border-white/10 bg-white/[0.03] px-2 text-[11px] font-medium text-zinc-300 hover:border-violet-400/40 hover:bg-violet-500/10 hover:text-violet-100"
              aria-label="Ouvrir la palette de modèles IA"
              aria-haspopup="dialog"
            >
              <ModelBrandIcon brand={currentModel.brand} size={22} />
              <span className="truncate">{currentModel.label}</span>
              <ChevronDown
                className="h-3.5 w-3.5 shrink-0 text-zinc-500"
                aria-hidden="true"
              />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-[280px]">
            Modèle actif : {currentModel.label} — cliquer pour ouvrir la palette
            de modèles IA
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <ModelPickerDialog
        open={open}
        onOpenChange={setOpen}
        builtinModel={currentModel.id}
        onPickBuiltin={(id) => void pickBuiltin(id)}
      />
    </>
  );
}

import { Check, Cpu } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { BUILTIN_MODELS, type BuiltinModelId } from "@/lib/types";

export interface ModelPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  builtinModel: BuiltinModelId;
  onPickBuiltin: (id: BuiltinModelId) => void;
}

export function ModelPickerDialog({
  open,
  onOpenChange,
  builtinModel,
  onPickBuiltin,
}: ModelPickerDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl border-zinc-800 bg-zinc-900">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-zinc-100">
            <Cpu className="h-4 w-4 text-violet-400" aria-hidden="true" />
            Choisir le modèle Luna
          </DialogTitle>
          <DialogDescription className="text-[13px] leading-relaxed text-zinc-400">
            Tous les modèles sont hébergés côté serveur. Aucun compte externe ou clé API
            n&apos;est nécessaire.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-2 sm:grid-cols-2">
          {BUILTIN_MODELS.map((model) => (
            <button
              key={model.id}
              type="button"
              onClick={() => {
                onPickBuiltin(model.id);
                onOpenChange(false);
              }}
              className={cn(
                "rounded-lg border px-3 py-3 text-left transition-colors",
                builtinModel === model.id
                  ? "border-violet-500/60 bg-violet-500/10"
                  : "border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900",
              )}
            >
              <span className="flex items-center gap-2 text-[13px] font-medium text-zinc-100">
                {builtinModel === model.id ? (
                  <Check className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" />
                ) : null}
                {model.label}
              </span>
              <span className="mt-1 block text-[11.5px] leading-relaxed text-zinc-500">
                {model.note}
              </span>
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

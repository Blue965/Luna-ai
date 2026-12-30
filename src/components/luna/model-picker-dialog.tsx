/**
 * Palette de modèles IA de Luna : recherche instantanée, logos de marque
 * (OpenAI, Google Gemini, Claude, DeepSeek, Qwen, Groq…) et sélection
 * enregistrée sur le compte.
 */
import { useEffect, useState } from "react";
import {
  Check,
  Command as CommandIcon,
  KeyRound,
  Loader2,
  Sparkles,
} from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ModelBrandIcon } from "@/components/luna/model-brand-icon";
import { useLunaStore } from "@/hooks/use-luna-store";
import { apiFetch } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import {
  BUILTIN_MODELS,
  MODEL_BRAND_LABELS,
  isAutoModel,
  type ModelBrand,
  type UserModelId,
} from "@/lib/types";
import {
  USER_PROVIDERS,
  byokModelId,
  providerModelsFor,
  type UserProviderPublic,
} from "@/lib/ai-providers";
import {
  chatgptModelId,
  getCachedChatGptModels,
  setCachedChatGptModels,
  type ChatGptModelInfo,
} from "@/lib/chatgpt-models";
import {
  chatGptListModels,
  chatGptStatus,
} from "@/lib/desktop-chatgpt";
import { isLunaDesktop } from "@/lib/desktop-bridge";

export interface ModelPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  builtinModel: UserModelId;
  onPickBuiltin: (id: UserModelId) => void;
}

const BRAND_ORDER: ModelBrand[] = [
  "openai",
  "google",
  "anthropic",
  "deepseek",
  "qwen",
  "xai",
  "meta",
  "mistral",
  "zhipu",
  "cohere",
  "groq",
  "other",
];

const MODEL_GROUPS = BRAND_ORDER.map((brand) => ({
  brand,
  models: BUILTIN_MODELS.filter((model) => model.brand === brand),
})).filter((group) => group.models.length > 0);

export function ModelPickerDialog({
  open,
  onOpenChange,
  builtinModel,
  onPickBuiltin,
}: ModelPickerDialogProps) {
  const missing = useLunaStore(
    (state) => state.config?.unconfiguredModelPrefixes,
  );
  const availabilityByModel = useLunaStore(
    (state) => state.config?.modelAvailability,
  );
  const [providers, setProviders] = useState<UserProviderPublic[]>([]);
  const [chatgptModels, setChatgptModels] = useState<ChatGptModelInfo[]>([]);
  const [chatgptLoading, setChatgptLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await apiFetch("/api/user/providers");
        if (!response.ok) return;
        const data = (await response.json().catch(() => null)) as {
          providers?: UserProviderPublic[];
        } | null;
        if (!cancelled) setProviders(data?.providers ?? []);
      } catch {
        /* Liste facultative : les modèles intégrés restent disponibles. */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!isLunaDesktop()) {
      setChatgptModels([]);
      return;
    }
    let cancelled = false;
    setChatgptModels(getCachedChatGptModels());
    setChatgptLoading(true);
    void (async () => {
      try {
        const status = await chatGptStatus();
        if (cancelled) return;
        const active =
          status?.accounts.find((account) => account.key === status.activeKey) ??
          null;
        if (active?.connected && active.planEnabled) {
          const list = await chatGptListModels(active.key);
          if (cancelled) return;
          setChatgptModels(setCachedChatGptModels(list));
        } else {
          setChatgptModels([]);
          setCachedChatGptModels([]);
        }
      } catch {
        /* Catalogue en cache conservé si le compte est momentanément hors ligne. */
      } finally {
        if (!cancelled) setChatgptLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  const providerModels = providers.flatMap((provider) => {
    const def = USER_PROVIDERS[provider.provider];
    return providerModelsFor(provider.provider, provider.model).map((model) => ({
      id: byokModelId(provider.provider, model.id),
      label: model.label,
      recommended: model.recommended,
      providerId: provider.provider,
      providerLabel: def.label,
      brand: def.brand,
      configuredModel: provider.model,
      keyHint: provider.keyHint,
      verified: provider.verified,
    }));
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="overflow-hidden gap-0 rounded-2xl border-white/10 bg-[#0c0c15] p-0 text-zinc-100 shadow-2xl shadow-violet-950/60 sm:max-w-[680px] sm:rounded-2xl [&>button]:right-5 [&>button]:top-5 [&>button]:text-zinc-500 [&>button:hover]:text-zinc-100">
        <DialogHeader className="border-b border-white/[0.07] px-5 py-4 pr-12 text-left">
          <DialogTitle className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-zinc-50">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-violet-400/30 bg-violet-500/15 text-violet-300">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            Palette de modèles IA
            <span className="ml-auto rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] font-normal text-zinc-500">
              {BUILTIN_MODELS.length +
                providerModels.length +
                chatgptModels.length}{" "}
              modèles
            </span>
          </DialogTitle>
          <DialogDescription className="text-[12px] leading-relaxed text-zinc-500">
            Choisis le cerveau de Luna pour tes prochaines demandes. Le
            changement est enregistré immédiatement sur ton compte.
          </DialogDescription>
        </DialogHeader>

        <Command
          shouldFilter
          className="bg-transparent text-zinc-100 [&_[cmdk-input-wrapper]]:border-b [&_[cmdk-input-wrapper]]:border-white/[0.07] [&_[cmdk-input-wrapper]]:px-4"
        >
          <CommandInput
            autoFocus
            placeholder="Rechercher un modèle, une marque, un fournisseur…"
            className="h-11 text-[13px] text-zinc-100 placeholder:text-zinc-500"
          />
          <CommandList className="max-h-[min(54vh,440px)] scrollbar-thin px-2 py-2">
            <CommandEmpty className="py-10 text-center text-[12.5px] text-zinc-500">
              Aucun modèle ne correspond à cette recherche.
            </CommandEmpty>
            {chatgptLoading ? (
              <div className="flex items-center gap-2 px-2.5 py-2 text-[11.5px] text-zinc-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Chargement des modèles de ton abonnement ChatGPT…
              </div>
            ) : null}
            {chatgptModels.length > 0 ? (
              <CommandGroup
                heading={
                  <span className="flex items-center gap-1.5">
                    <ModelBrandIcon brand="openai" size={16} />
                    Mon abonnement ChatGPT
                  </span>
                }
                className="mb-1 [&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:items-center [&_[cmdk-group-heading]]:gap-1.5 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.16em] [&_[cmdk-group-heading]]:text-emerald-400/80"
              >
                {chatgptModels.map((model) => {
                  const id = chatgptModelId(model.slug);
                  const active = builtinModel === id;
                  const routeSummary =
                    "via ton abonnement ChatGPT · jetons conservés dans Luna Desktop";
                  const details = `${model.label} (${id}) · ${routeSummary}`;
                  return (
                    <CommandItem
                      key={id}
                      value={`${id} ${model.label} chatgpt openai abonnement`}
                      title={details}
                      onSelect={() => {
                        onPickBuiltin(id);
                        onOpenChange(false);
                      }}
                      className={cn(
                        "group flex cursor-pointer items-center !gap-3 !rounded-xl !px-2.5 !py-2.5 text-left outline-none transition-colors",
                        "data-[selected=true]:!bg-emerald-500/10 data-[selected=true]:!text-zinc-100",
                        active &&
                          "bg-emerald-500/[0.08] ring-1 ring-inset ring-emerald-400/25",
                      )}
                    >
                      <ModelBrandIcon brand="openai" size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-zinc-100">
                            {model.label}
                          </span>
                          <span className="shrink-0 rounded-full border border-emerald-400/20 bg-emerald-500/10 px-1.5 py-px text-[9.5px] font-medium text-emerald-300">
                            Abonnement
                          </span>
                          {active ? (
                            <Check
                              className="ml-1 h-3 w-3 shrink-0 text-emerald-300"
                              aria-hidden="true"
                            />
                          ) : null}
                        </span>
                        <span className="mt-0.5 block truncate text-[11.5px] text-zinc-500">
                          {routeSummary}
                        </span>
                        <span className="mt-0.5 block truncate font-mono text-[10px] text-zinc-600">
                          Modèle envoyé : {model.slug}
                        </span>
                      </span>
                      <span className="hidden shrink-0 rounded-full border border-emerald-400/20 bg-emerald-500/5 px-2 py-0.5 font-mono text-[9.5px] text-emerald-300 sm:inline">
                        ChatGPT
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null}
            {providerModels.length > 0 ? (
              <CommandGroup
                heading={
                  <span className="flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                    Tes fournisseurs
                  </span>
                }
                className="mb-1 [&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:items-center [&_[cmdk-group-heading]]:gap-1.5 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.16em] [&_[cmdk-group-heading]]:text-cyan-400/80"
              >
                {providerModels.map((model) => {
                  const active = builtinModel === model.id;
                  const routeSummary = `via ${model.providerLabel} avec ta clé (${model.keyHint})${model.verified ? " · vérifiée" : " · non vérifiée"}`;
                  const details = `${model.label} (${model.id}) · ${model.providerLabel} · ${routeSummary}`;
                  return (
                    <CommandItem
                      key={model.id}
                      value={`${model.id} ${model.label} ${model.providerLabel} byok clé personnelle ${model.brand}`}
                      title={details}
                      onSelect={() => {
                        onPickBuiltin(model.id);
                        onOpenChange(false);
                      }}
                      className={cn(
                        "group flex cursor-pointer items-center !gap-3 !rounded-xl !px-2.5 !py-2.5 text-left outline-none transition-colors",
                        "data-[selected=true]:!bg-cyan-500/10 data-[selected=true]:!text-zinc-100",
                        active && "bg-cyan-500/[0.08] ring-1 ring-inset ring-cyan-400/25",
                      )}
                    >
                      <ModelBrandIcon brand={model.brand} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-zinc-100">
                            {model.label}
                          </span>
                          <span className="shrink-0 rounded-full border border-cyan-400/20 bg-cyan-500/10 px-1.5 py-px text-[9.5px] font-medium text-cyan-300">
                            Ta clé
                          </span>
                          {model.recommended ? (
                            <span className="shrink-0 rounded-full border border-violet-400/20 bg-violet-500/10 px-1.5 py-px text-[9.5px] font-medium text-violet-300">
                              Recommandé
                            </span>
                          ) : null}
                          {active ? (
                            <Check className="ml-1 h-3 w-3 shrink-0 text-cyan-300" aria-hidden="true" />
                          ) : null}
                        </span>
                        <span className="mt-0.5 block truncate text-[11.5px] text-zinc-500">
                          {routeSummary}
                        </span>
                        <span className="mt-0.5 block truncate font-mono text-[10px] text-zinc-600">
                          Modèle envoyé : {model.id.split("/").slice(2).join("/")}
                        </span>
                      </span>
                      <span className="hidden shrink-0 rounded-full border border-cyan-400/20 bg-cyan-500/5 px-2 py-0.5 font-mono text-[9.5px] text-cyan-300 sm:inline">
                        {model.providerLabel}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ) : null}
            {MODEL_GROUPS.map(({ brand, models }) => (
              <CommandGroup
                key={brand}
                heading={
                  <span className="flex items-center gap-1.5">
                    <ModelBrandIcon brand={brand} size={16} />
                    {MODEL_BRAND_LABELS[brand]}
                  </span>
                }
                className="mb-1 [&_[cmdk-group-heading]]:flex [&_[cmdk-group-heading]]:items-center [&_[cmdk-group-heading]]:gap-1.5 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.16em] [&_[cmdk-group-heading]]:text-zinc-500"
              >
                {models.map((model) => {
                  const availability = availabilityByModel?.[model.id];
                  const needsKey = availability
                    ? !availability.available
                    : missing?.includes(model.id.split("/")[0]);
                  const active = builtinModel === model.id;
                  const auto =
                    (availability?.mode ??
                      (isAutoModel(model.id) ? "auto" : "exact")) === "auto";
                  const routeProvider =
                    availability?.activeProviderLabel ?? model.provider;
                  const sentModel = availability
                    ? availability.activeModel
                    : model.id.split("/").slice(1).join("/");
                  const primaryProvider = availability?.routes[0]?.provider;
                  const substituted = Boolean(
                    availability?.available &&
                    primaryProvider &&
                    availability.activeProvider !== primaryProvider,
                  );
                  const routeSummary = availability
                    ? availability.available
                      ? auto
                        ? `${substituted ? `Auto · repli via ${routeProvider}` : `Auto · ${routeProvider} choisit`}${sentModel ? ` · envoi : ${sentModel}` : " · aucun id de modèle envoyé"}`
                        : `${substituted ? "repli via" : "via"} ${routeProvider} · envoi : ${sentModel ?? model.id}`
                      : (availability.reason ??
                        "Aucune route configurée sur le serveur")
                    : "Route vérifiée à la connexion du serveur";
                  const details = `${model.label} (${model.id}) · ${auto ? "Auto" : "Modèle précis"} · ${routeSummary} · ${model.note}`;
                  return (
                    <CommandItem
                      key={model.id}
                      disabled={needsKey}
                      value={`${model.id} ${model.label} ${model.provider} ${MODEL_BRAND_LABELS[model.brand]} ${model.tag ?? ""} ${model.note} ${routeSummary}`}
                      title={details}
                      onSelect={() => {
                        onPickBuiltin(model.id);
                        onOpenChange(false);
                      }}
                      className={cn(
                        "group flex cursor-pointer items-center !gap-3 !rounded-xl !px-2.5 !py-2.5 text-left outline-none transition-colors",
                        "data-[selected=true]:!bg-violet-500/10 data-[selected=true]:!text-zinc-100",
                        active &&
                          "bg-violet-500/[0.08] ring-1 ring-inset ring-violet-400/25",
                        needsKey && "opacity-55",
                      )}
                    >
                      <ModelBrandIcon brand={model.brand} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-zinc-100">
                            {model.label}
                          </span>
                          {model.tag ? (
                            <span className="shrink-0 rounded-full border border-violet-400/20 bg-violet-500/10 px-1.5 py-px text-[9.5px] font-medium text-violet-300">
                              {model.tag}
                            </span>
                          ) : null}
                          {auto ? (
                            <span className="shrink-0 rounded-full border border-sky-400/20 bg-sky-500/10 px-1.5 py-px font-mono text-[9px] font-medium text-sky-300">
                              Auto
                            </span>
                          ) : null}
                          {model.id.endsWith(":free") ? (
                            <span className="shrink-0 rounded-full border border-emerald-400/20 bg-emerald-500/10 px-1.5 py-px font-mono text-[9px] font-medium text-emerald-300">
                              :free
                            </span>
                          ) : null}
                          {active ? (
                            <Check
                              className="ml-1 h-3 w-3 shrink-0 text-violet-300"
                              aria-hidden="true"
                            />
                          ) : null}
                        </span>
                        <span className="mt-0.5 block truncate text-[11.5px] text-zinc-500">
                          {needsKey ? routeSummary : model.note}
                        </span>
                        {!needsKey ? (
                          <span className="mt-0.5 block truncate font-mono text-[10px] text-zinc-600">
                            {routeSummary}
                          </span>
                        ) : null}
                      </span>
                      <span className="hidden shrink-0 rounded-full border border-white/[0.07] bg-white/[0.03] px-2 py-0.5 font-mono text-[9.5px] text-zinc-500 sm:inline">
                        {routeProvider}
                      </span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
          <div className="flex items-center justify-between gap-3 border-t border-white/[0.07] px-4 py-2.5 text-[10.5px] text-zinc-500">
            <span className="flex items-center gap-1.5">
              <CommandIcon className="h-3 w-3" aria-hidden="true" />
              Recherche instantanée
            </span>
            <span className="hidden sm:inline">
              Entrée pour choisir · Échap pour fermer
            </span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

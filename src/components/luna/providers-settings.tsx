/**
 * Paramètres → Fournisseurs IA : ajouter ses propres clés API (OpenAI,
 * Google Gemini, DeepSeek…) pour utiliser ses modèles dans Luna.
 *
 * Les clés sont envoyées une seule fois au serveur, vérifiées, chiffrées et
 * ne sont plus jamais renvoyées au navigateur (seule une fin masquée est
 * affichée).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ModelBrandIcon } from "@/components/luna/model-brand-icon";
import { ChatGptPlanCard } from "@/components/luna/chatgpt-plan-card";
import { apiFetch } from "@/lib/api-client";
import { useLunaStore } from "@/hooks/use-luna-store";
import {
  USER_PROVIDERS,
  USER_PROVIDER_LIST,
  byokModelLabel,
  providerModelsFor,
  type UserProviderId,
  type UserProviderPublic,
} from "@/lib/ai-providers";
import type { UserPreferences } from "@/lib/types";

const CUSTOM_MODEL = "__custom__";

interface ProvidersListResponse {
  providers?: UserProviderPublic[];
  error?: string;
}

interface ProviderSaveResponse extends ProvidersListResponse {
  ok?: boolean;
  verified?: boolean;
  detail?: string;
}

interface ProviderDeleteResponse extends ProvidersListResponse {
  ok?: boolean;
  resetModel?: boolean;
  preferences?: UserPreferences;
  error?: string;
}

export function ProvidersSettings() {
  const user = useLunaStore((s) => s.user);
  const setUser = useLunaStore((s) => s.setUser);
  const [providers, setProviders] = useState<UserProviderPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyProvider, setBusyProvider] = useState<UserProviderId | null>(null);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<UserProviderPublic | null>(null);
  const [providerId, setProviderId] = useState<UserProviderId>("openai");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [modelChoice, setModelChoice] = useState("");
  const [customModel, setCustomModel] = useState("");
  const [saving, setSaving] = useState(false);

  const loadProviders = useCallback(async () => {
    try {
      const response = await apiFetch("/api/user/providers");
      const data = (await response.json().catch(() => null)) as
        | ProvidersListResponse
        | null;
      if (!response.ok) {
        setLoadError(data?.error ?? "Impossible de charger les fournisseurs.");
        return;
      }
      setProviders(data?.providers ?? []);
      setLoadError(null);
    } catch {
      setLoadError("Erreur réseau pendant le chargement des fournisseurs.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  const def = USER_PROVIDERS[providerId];
  const modelOptions = useMemo(
    () => providerModelsFor(providerId, editing?.provider === providerId ? editing.model : undefined),
    [providerId, editing],
  );
  const effectiveModel =
    modelChoice === CUSTOM_MODEL ? customModel.trim() : modelChoice;

  const openAddDialog = () => {
    setEditing(null);
    setProviderId("openai");
    setApiKey("");
    setShowKey(false);
    setModelChoice(USER_PROVIDERS.openai.defaultModel);
    setCustomModel("");
    setDialogOpen(true);
  };

  const openEditDialog = (provider: UserProviderPublic) => {
    const definition = USER_PROVIDERS[provider.provider];
    const isPreset = definition.models.some((model) => model.id === provider.model);
    setEditing(provider);
    setProviderId(provider.provider);
    setApiKey("");
    setShowKey(false);
    setModelChoice(isPreset ? provider.model : CUSTOM_MODEL);
    setCustomModel(isPreset ? "" : provider.model);
    setDialogOpen(true);
  };

  const selectProvider = (next: UserProviderId) => {
    if (editing) return;
    setProviderId(next);
    setModelChoice(USER_PROVIDERS[next].defaultModel);
    setCustomModel("");
  };

  const keyChanged = apiKey.trim().length > 0;
  const modelChanged = !editing || effectiveModel !== editing.model;
  const modelValid =
    effectiveModel.length > 0 && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/.test(effectiveModel);
  const keyValid = !keyChanged || /^[\x21-\x7E]{8,300}$/.test(apiKey.trim());
  const canSubmit =
    !saving &&
    modelValid &&
    keyValid &&
    (keyChanged || modelChanged) &&
    (editing ? true : keyChanged);

  const submit = async () => {
    if (!canSubmit) return;
    setSaving(true);
    try {
      const response = await apiFetch("/api/user/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: providerId,
          model: effectiveModel,
          ...(keyChanged ? { apiKey: apiKey.trim() } : {}),
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | ProviderSaveResponse
        | null;
      if (!response.ok) {
        toast.error(data?.error ?? "Impossible d'enregistrer le fournisseur.");
        return;
      }
      setProviders(data?.providers ?? []);
      setDialogOpen(false);
      if (data?.verified === false) {
        toast.warning(
          `${def.label} enregistré, mais la clé n'a pas pu être vérifiée${data.detail ? ` : ${data.detail}` : "."}`,
        );
      } else {
        toast.success(
          `${def.label} ajouté. Choisis « ${byokModelLabel(`byok/${providerId}/${effectiveModel}`)} » dans la palette de modèles.`,
        );
      }
    } catch {
      toast.error("Erreur réseau pendant l'enregistrement du fournisseur.");
    } finally {
      setSaving(false);
    }
  };

  const removeProvider = async (provider: UserProviderPublic) => {
    const definition = USER_PROVIDERS[provider.provider];
    setBusyProvider(provider.provider);
    try {
      const response = await apiFetch("/api/user/providers", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: provider.provider }),
      });
      const data = (await response.json().catch(() => null)) as
        | ProviderDeleteResponse
        | null;
      if (!response.ok) {
        toast.error(data?.error ?? "Impossible de supprimer le fournisseur.");
        return;
      }
      setProviders(data?.providers ?? []);
      if (data?.preferences && user) {
        setUser({ ...user, preferences: data.preferences });
      }
      toast.success(
        data?.resetModel
          ? `${definition.label} supprimé. Le modèle Luna par défaut a été rétabli.`
          : `${definition.label} supprimé.`,
      );
    } catch {
      toast.error("Erreur réseau pendant la suppression du fournisseur.");
    } finally {
      setBusyProvider(null);
    }
  };

  return (
    <>
      <ChatGptPlanCard />
      <section
        aria-labelledby="providers-heading"
        className="mt-5 rounded-xl border border-zinc-800 bg-zinc-925 p-5"
      >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="providers-heading"
            className="flex items-center gap-2 text-[15px] font-semibold text-zinc-100"
          >
            <KeyRound className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            Fournisseurs IA
            <span className="rounded-full border border-cyan-400/25 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-cyan-300">
              Tes clés
            </span>
          </h2>
          <p className="mt-1.5 max-w-xl text-[12.5px] leading-relaxed text-zinc-400">
            Ajoute tes propres clés API (OpenAI, Google Gemini, DeepSeek…) pour
            utiliser leurs modèles dans Luna. Les appels sont alors facturés par
            ton fournisseur.
          </p>
        </div>
        <Button
          type="button"
          onClick={openAddDialog}
          className="h-9 gap-2 bg-violet-600 font-medium text-white hover:bg-violet-500"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Ajouter un fournisseur
        </Button>
      </div>

      {loading ? (
        <div className="mt-5 flex items-center gap-2 text-[12.5px] text-zinc-500">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Chargement de tes fournisseurs…
        </div>
      ) : loadError ? (
        <div className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-red-500/25 bg-red-500/5 px-3.5 py-3 text-[12.5px] text-red-300">
          {loadError}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadProviders()}
            className="h-7 border-zinc-700 text-zinc-300 hover:bg-zinc-800"
          >
            Réessayer
          </Button>
        </div>
      ) : providers.length === 0 ? (
        <div className="mt-5 rounded-lg border border-dashed border-zinc-700 bg-zinc-950/50 p-4">
          <p className="text-[12.5px] text-zinc-400">
            Aucun fournisseur personnel configuré. Luna utilise pour l&apos;instant
            les modèles intégrés.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {USER_PROVIDER_LIST.map((provider) => (
              <button
                key={provider.id}
                type="button"
                onClick={() => {
                  openAddDialog();
                  setProviderId(provider.id);
                  setModelChoice(provider.defaultModel);
                }}
                className="inline-flex items-center gap-2 rounded-full border border-zinc-700/80 bg-zinc-900 px-3 py-1.5 text-[11.5px] text-zinc-300 transition-colors hover:border-violet-500/50 hover:text-violet-200"
              >
                <ModelBrandIcon brand={provider.brand} size={18} />
                {provider.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <ul className="mt-5 space-y-2.5">
          {providers.map((provider) => {
            const definition = USER_PROVIDERS[provider.provider];
            const modelLabel =
              definition.models.find((model) => model.id === provider.model)
                ?.label ?? provider.model;
            const busy = busyProvider === provider.provider;
            return (
              <li
                key={provider.provider}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3.5 py-3"
              >
                <ModelBrandIcon brand={definition.brand} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[13.5px] font-semibold text-zinc-100">
                      {definition.label}
                    </p>
                    <span className="rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 font-mono text-[10.5px] text-zinc-400">
                      {provider.keyHint}
                    </span>
                    {provider.verified ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                        <Check className="h-3 w-3" aria-hidden="true" />
                        Clé vérifiée
                      </span>
                    ) : (
                      <span className="text-[11px] text-amber-400">
                        Clé non vérifiée
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[12px] text-zinc-500">
                    Modèle : <span className="text-zinc-300">{modelLabel}</span>
                    {modelLabel !== provider.model ? (
                      <span className="font-mono text-zinc-600"> ({provider.model})</span>
                    ) : null}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openEditDialog(provider)}
                    disabled={busy}
                    className="h-8 gap-1.5 border-zinc-700 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                    aria-label={`Modifier ${definition.label}`}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    Modifier
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => void removeProvider(provider)}
                    disabled={busy}
                    className="h-8 w-8 text-zinc-500 hover:bg-red-500/10 hover:text-red-400"
                    aria-label={`Supprimer ${definition.label}`}
                  >
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    )}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4 flex items-start gap-2 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3 text-[12px] leading-relaxed text-zinc-500">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
        Tes clés sont chiffrées côté serveur et ne sont jamais renvoyées au
        navigateur. Tu peux les remplacer ou les supprimer à tout moment.
        Sélectionne ensuite le modèle correspondant dans la palette de modèles
        du chat.
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto border-zinc-800 bg-zinc-950 scrollbar-thin sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[16px] text-zinc-50">
              <KeyRound className="h-4.5 w-4.5 text-cyan-400" aria-hidden="true" />
              {editing ? `Modifier ${USER_PROVIDERS[editing.provider].label}` : "Ajouter un fournisseur"}
            </DialogTitle>
            <DialogDescription className="text-[12.5px] leading-relaxed text-zinc-400">
              Choisis un fournisseur, colle ta clé API et sélectionne le modèle
              à utiliser. La clé est vérifiée puis chiffrée côté serveur.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <Label className="text-[12.5px] text-zinc-300">Fournisseur</Label>
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {USER_PROVIDER_LIST.map((provider) => {
                  const active = providerId === provider.id;
                  const disabled = Boolean(editing) && provider.id !== editing?.provider;
                  return (
                    <button
                      key={provider.id}
                      type="button"
                      onClick={() => selectProvider(provider.id)}
                      disabled={disabled}
                      aria-pressed={active}
                      className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors ${
                        active
                          ? "border-violet-400/60 bg-violet-500/10 text-zinc-50"
                          : "border-zinc-800 bg-zinc-900/60 text-zinc-300 hover:border-zinc-700"
                      } ${disabled ? "cursor-not-allowed opacity-40" : ""}`}
                    >
                      <ModelBrandIcon brand={provider.brand} size={28} />
                      <span className="min-w-0">
                        <span className="block truncate text-[12.5px] font-medium">
                          {provider.label}
                        </span>
                        <span className="block truncate text-[10.5px] text-zinc-500">
                          {provider.models.length} modèle{provider.models.length > 1 ? "s" : ""}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11.5px] text-zinc-500">{def.description}</p>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="provider-api-key" className="text-[12.5px] text-zinc-300">
                  Clé API {editing ? <span className="text-zinc-600">(laisser vide pour conserver l&apos;actuelle)</span> : null}
                </Label>
                <a
                  href={def.keysUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="inline-flex items-center gap-1 text-[11.5px] text-violet-300 hover:text-violet-200"
                >
                  Obtenir une clé
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>
              <div className="relative mt-1.5">
                <Input
                  id="provider-api-key"
                  type={showKey ? "text" : "password"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={editing ? `${USER_PROVIDERS[editing.provider].keyHint} (inchangée)` : def.keyPlaceholder}
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={300}
                  className="h-10 border-zinc-800 bg-zinc-900/70 pr-10 font-mono text-[12.5px]"
                />
                <button
                  type="button"
                  onClick={() => setShowKey((value) => !value)}
                  className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                  aria-label={showKey ? "Masquer la clé API" : "Afficher la clé API"}
                >
                  {showKey ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-zinc-500">
                {def.keyHint}. La clé n&apos;est jamais réaffichée après
                l&apos;enregistrement.
              </p>
            </div>

            <div>
              <Label className="text-[12.5px] text-zinc-300">Modèle</Label>
              <Select value={modelChoice} onValueChange={setModelChoice}>
                <SelectTrigger className="mt-1.5 border-zinc-800 bg-zinc-900/70">
                  <SelectValue placeholder="Choisir un modèle" />
                </SelectTrigger>
                <SelectContent className="border-zinc-800 bg-zinc-900">
                  {modelOptions.map((model) => (
                    <SelectItem key={model.id} value={model.id}>
                      {model.label}
                      {model.recommended ? " · recommandé" : ""}
                      <span className="ml-1 font-mono text-[10.5px] text-zinc-500">
                        {model.id}
                      </span>
                    </SelectItem>
                  ))}
                  <SelectItem value={CUSTOM_MODEL}>Autre modèle…</SelectItem>
                </SelectContent>
              </Select>
              {modelChoice === CUSTOM_MODEL ? (
                <Input
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                  placeholder="Identifiant exact du modèle, ex. gpt-6-astra"
                  aria-label="Identifiant du modèle personnalisé"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={100}
                  className="mt-2 h-10 border-zinc-800 bg-zinc-900/70 font-mono text-[12.5px]"
                />
              ) : null}
              {!modelValid && effectiveModel.length > 0 ? (
                <p className="mt-1.5 text-[11.5px] text-red-400">
                  Identifiant de modèle invalide (lettres, chiffres, . _ : / -).
                </p>
              ) : !modelValid && modelChoice === CUSTOM_MODEL ? (
                <p className="mt-1.5 text-[11.5px] text-amber-400">
                  Saisis l&apos;identifiant exact du modèle fourni par {def.label}.
                </p>
              ) : null}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={saving}
              className="border-zinc-700 text-zinc-300 hover:bg-zinc-800"
            >
              Annuler
            </Button>
            <Button
              type="button"
              onClick={() => void submit()}
              disabled={!canSubmit}
              className="gap-2 bg-violet-600 text-white hover:bg-violet-500"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              )}
              {editing ? "Enregistrer" : "Vérifier et ajouter"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </section>
    </>
  );
}

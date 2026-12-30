/**
 * Fournisseurs IA personnels (BYOK — « bring your own key »).
 *
 * Catalogue partagé client/serveur : libellés, URL des clés, points d'accès
 * OpenAI-compatibles et modèles suggérés. Les clés API ne figurent jamais ici
 * et ne sont jamais renvoyées au navigateur.
 *
 * Pour ajouter un fournisseur plus tard : ajouter son identifiant à
 * USER_PROVIDER_IDS et son entrée dans USER_PROVIDERS. Le reste (formulaire,
 * chiffrement, routage des appels, palette de modèles) suit automatiquement.
 */
import type { ModelBrand } from "./types";

export const USER_PROVIDER_IDS = ["openai", "gemini", "deepseek"] as const;

export type UserProviderId = (typeof USER_PROVIDER_IDS)[number];

/** Fournisseur côté serveur pour la traçabilité des réponses. */
export type UserProviderUsageId = "openai" | "google" | "deepseek";

export interface UserProviderModelPreset {
  id: string;
  label: string;
  recommended?: boolean;
}

export interface UserProviderDefinition {
  id: UserProviderId;
  label: string;
  brand: ModelBrand;
  description: string;
  /** Variable d'environnement ou indice de format de clé affiché dans l'aide. */
  keyHint: string;
  keyPlaceholder: string;
  /** Page officielle où créer sa clé API. */
  keysUrl: string;
  /** Base OpenAI-compatible : les appels POST visent `${baseUrl}/chat/completions`. */
  baseUrl: string;
  /** Identifiant de fournisseur utilisé dans ModelUsage / les réponses IA. */
  usageProvider: UserProviderUsageId;
  defaultModel: string;
  models: readonly UserProviderModelPreset[];
}

export const USER_PROVIDERS: Record<UserProviderId, UserProviderDefinition> = {
  openai: {
    id: "openai",
    label: "OpenAI",
    brand: "openai",
    description: "GPT-6 Astra, Sol et Luna avec ta propre clé OpenAI.",
    keyHint: "Commence par « sk-… »",
    keyPlaceholder: "sk-...",
    keysUrl: "https://platform.openai.com/api-keys",
    baseUrl: "https://api.openai.com/v1",
    usageProvider: "openai",
    defaultModel: "gpt-6-astra",
    models: [
      { id: "gpt-6-astra", label: "GPT-6 Astra", recommended: true },
      { id: "gpt-6-sol", label: "GPT-6 Sol" },
      { id: "gpt-6-luna", label: "GPT-6 Luna" },
    ],
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    brand: "google",
    description: "Gemini 4 Argon et Gemini 3.8 Flash via Google AI Studio.",
    keyHint: "Commence par « AIza… »",
    keyPlaceholder: "AIza...",
    keysUrl: "https://aistudio.google.com/app/apikey",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    usageProvider: "google",
    defaultModel: "gemini-4-argon",
    models: [
      { id: "gemini-4-argon", label: "Gemini 4 Argon", recommended: true },
      { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
    ],
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    brand: "deepseek",
    description: "DeepSeek Reasoner et DeepSeek Chat avec ta clé DeepSeek.",
    keyHint: "Commence par « sk-… »",
    keyPlaceholder: "sk-...",
    keysUrl: "https://platform.deepseek.com/api_keys",
    baseUrl: "https://api.deepseek.com/v1",
    usageProvider: "deepseek",
    defaultModel: "deepseek-reasoner",
    models: [
      { id: "deepseek-reasoner", label: "DeepSeek Reasoner", recommended: true },
      { id: "deepseek-chat", label: "DeepSeek Chat" },
    ],
  },
};

export const USER_PROVIDER_LIST: readonly UserProviderDefinition[] =
  USER_PROVIDER_IDS.map((id) => USER_PROVIDERS[id]);

export function isUserProviderId(value: unknown): value is UserProviderId {
  return (
    typeof value === "string" &&
    (USER_PROVIDER_IDS as readonly string[]).includes(value)
  );
}

/** Identifiant de modèle Luna pour un modèle servi avec la clé de l'utilisateur. */
export type ByokModelId = `byok/${UserProviderId}/${string}`;

export const BYOK_MODEL_PREFIX = "byok/";

/** Caractères acceptés dans un identifiant de modèle envoyé au fournisseur. */
export const PROVIDER_MODEL_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;

export function byokModelId(provider: UserProviderId, model: string): ByokModelId {
  return `byok/${provider}/${model}`;
}

export function parseByokModelId(
  value: string,
): { provider: UserProviderId; model: string } | null {
  if (!value.startsWith(BYOK_MODEL_PREFIX)) return null;
  const rest = value.slice(BYOK_MODEL_PREFIX.length);
  const slash = rest.indexOf("/");
  if (slash <= 0) return null;
  const provider = rest.slice(0, slash);
  const model = rest.slice(slash + 1);
  if (!isUserProviderId(provider)) return null;
  if (!PROVIDER_MODEL_ID_PATTERN.test(model)) return null;
  return { provider, model };
}

export function isByokModelId(value: string): value is ByokModelId {
  return parseByokModelId(value) !== null;
}

/** Libellé lisible d'un modèle personnel, ex. « OpenAI · GPT-6 Astra ». */
export function byokModelLabel(modelId: string): string {
  const parsed = parseByokModelId(modelId);
  if (!parsed) return modelId;
  const def = USER_PROVIDERS[parsed.provider];
  const preset = def.models.find((model) => model.id === parsed.model);
  return `${def.label} · ${preset?.label ?? parsed.model}`;
}

/** Modèles proposés pour un fournisseur configuré (préréglages + modèle personnalisé). */
export function providerModelsFor(
  provider: UserProviderId,
  configuredModel?: string,
): Array<{ id: string; label: string; recommended?: boolean }> {
  const def = USER_PROVIDERS[provider];
  const models: Array<{ id: string; label: string; recommended?: boolean }> =
    def.models.map((model) => ({ ...model }));
  if (configuredModel && !models.some((model) => model.id === configuredModel)) {
    models.unshift({ id: configuredModel, label: configuredModel });
  }
  return models;
}

/** Vue publique d'un fournisseur configuré (jamais la clé). */
export interface UserProviderPublic {
  provider: UserProviderId;
  model: string;
  /** Fin masquée de la clé, ex. « ••••••••a1b2 ». */
  keyHint: string;
  addedAt: string;
  verified: boolean;
}

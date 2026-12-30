/**
 * Routage des modèles Luna vers les passerelles qui les servent réellement.
 *
 * Les identifiants ci-dessous ont été vérifiés le 2026-12-28 auprès des
 * catalogues publics des passerelles (`/models`) :
 * - OpenRouter, Requesty, OrcaRouter, xKiro, FLM, GrexLabs et Pollinations.
 * - Groq répond 401 sans clé : ses identifiants historiques du catalogue sont
 *   conservés et ne seront utilisés que si `GROQ_API_KEY` est présente.
 * - Cohere est appelé directement avec l'identifiant officiel `command-a-03-2025`.
 *
 * Aucune clé n'est renvoyée au client : seul l'état configuré/indisponible
 * de chaque route est exposé dans /api/config.
 */
import type {
  AiProviderId,
  ModelAvailability,
  ModelRouteMode,
  ModelRoutePublic,
} from "@/lib/types";
import { BUILTIN_MODELS, isAutoModel } from "@/lib/types";

export interface ModelRouteSpec {
  provider: AiProviderId;
  /** Identifiant réellement envoyé à la passerelle (null = aucun modèle envoyé). */
  model: string | null;
  mode: ModelRouteMode;
}

export const PROVIDER_LABELS: Record<AiProviderId, string> = {
  lovable: "Luna Gateway",
  xkiro: "xKiro",
  groq: "Groq",
  requesty: "Requesty",
  orcarouter: "OrcaRouter",
  cohere: "Cohere",
  openrouter: "OpenRouter",
  flm: "FLM",
  grexlabs: "GrexLabs",
  pollinations: "Pollinations",
  zai: "Z.ai",
  openai: "OpenAI",
  google: "Google Gemini",
  deepseek: "DeepSeek",
  anthropic: "Anthropic",
  demo: "Démo",
};

/** Variables d'environnement serveur requises par passerelle. */
export const PROVIDER_KEY_ENV: Partial<Record<AiProviderId, string>> = {
  lovable: "LOVABLE_API_KEY",
  xkiro: "XKIRO_API_KEY",
  groq: "GROQ_API_KEY",
  cohere: "COHERE_API_KEY",
  requesty: "REQUESTY_API_KEY",
  orcarouter: "ORCAROUTER_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
};

type EnvLike = Record<string, string | undefined>;

const FREE_SUFFIX = ":free";

function withoutFreeSuffix(model: string): string {
  return model.endsWith(FREE_SUFFIX)
    ? model.slice(0, -FREE_SUFFIX.length)
    : model;
}

/**
 * xKiro expose ses modèles gratuits Qwen/Meta/Stealth/Reflection/Recursive/
 * Subquadratic avec `:free`, mais les modèles Cohere et SenseNova sans suffixe.
 */
const XKIRO_SUFFIXED_OWNERS = new Set([
  "qwen",
  "meta",
  "stealth",
  "reflection",
  "recursive",
  "subquadratic",
]);

function xkiroModelId(model: string): string {
  if (!model.endsWith(FREE_SUFFIX)) return model;
  const owner = model.slice(0, model.indexOf("/"));
  return XKIRO_SUFFIXED_OWNERS.has(owner) ? model : withoutFreeSuffix(model);
}

/** OpenRouter garde `:free` sur ses modèles, sauf son routeur `openrouter/free`. */
function openRouterModelId(model: string): string {
  return model.startsWith("openrouter/") ? withoutFreeSuffix(model) : model;
}

/** Alias vérifiés dans le catalogue Requesty. */
const REQUESTY_ALIASES: Record<string, string> = {
  "gpt-6-luna": "openai/gpt-6-luna",
  "anthropic/claude-sonnet-4.6": "anthropic/claude-sonnet-4-6",
  "anthropic/claude-opus-4.6": "anthropic/claude-opus-4-6",
};

function requestyModelId(model: string): string {
  const clean = withoutFreeSuffix(model);
  return REQUESTY_ALIASES[clean] ?? clean;
}

function orcaRouterModelId(model: string): string {
  return withoutFreeSuffix(model);
}

/**
 * Modèles « Auto » : la passerelle choisit elle-même le modèle final.
 * La route sélectionnée passe en premier, puis les autres passerelles Auto
 * prennent le relais en cas d'échec (le repli est signalé à l'interface).
 */
const AUTO_SPECS: Record<string, ModelRouteSpec> = {
  "flm/auto:free": { provider: "flm", model: "auto", mode: "auto" },
  "grexlabs/auto:free": {
    provider: "grexlabs",
    model: "auto:free",
    mode: "auto",
  },
  "pollinations/text:free": {
    provider: "pollinations",
    model: null,
    mode: "auto",
  },
  "openrouter/openrouter/free:free": {
    provider: "openrouter",
    model: "openrouter/free",
    mode: "auto",
  },
  "orcarouter/orcarouter/free:free": {
    provider: "orcarouter",
    model: "orcarouter/free",
    mode: "auto",
  },
};

const KEYLESS_AUTO_ORDER: AiProviderId[] = ["flm", "grexlabs", "pollinations"];
const KEYED_AUTO_ORDER: AiProviderId[] = ["openrouter", "orcarouter"];

function autoRouteSpecs(catalogId: string): ModelRouteSpec[] {
  const primary = AUTO_SPECS[catalogId];
  if (!primary) return [];
  const byProvider = new Map<AiProviderId, ModelRouteSpec>();
  byProvider.set(primary.provider, primary);
  for (const provider of [...KEYLESS_AUTO_ORDER, ...KEYED_AUTO_ORDER]) {
    if (byProvider.has(provider)) continue;
    const spec = Object.values(AUTO_SPECS).find(
      (candidate) => candidate.provider === provider,
    );
    if (spec) byProvider.set(provider, spec);
  }
  return [
    primary,
    ...Array.from(byProvider.values()).filter((s) => s !== primary),
  ];
}

/**
 * Routes exactes vérifiées pour les familles principales. L'ordre respecte
 * la passerelle annoncée dans la palette avant d'essayer les autres
 * passerelles qui proposent réellement le même modèle.
 */
const VERIFIED_ROUTES: Record<string, ModelRouteSpec[]> = {
  "openai/gpt-6-astra": [
    { provider: "lovable", model: "openai/gpt-6-astra", mode: "exact" },
    { provider: "openrouter", model: "openai/gpt-6-astra", mode: "exact" },
    { provider: "requesty", model: "openai/gpt-6-astra", mode: "exact" },
    { provider: "orcarouter", model: "openai/gpt-6-astra", mode: "exact" },
    { provider: "xkiro", model: "openai/gpt-6-astra", mode: "exact" },
  ],
  "requesty/gpt-6-luna": [
    { provider: "requesty", model: "openai/gpt-6-luna", mode: "exact" },
    { provider: "openrouter", model: "openai/gpt-6-luna", mode: "exact" },
    { provider: "orcarouter", model: "openai/gpt-6-luna", mode: "exact" },
    { provider: "xkiro", model: "openai/gpt-6-luna", mode: "exact" },
  ],
  "openai/gpt-6-sol": [
    { provider: "lovable", model: "openai/gpt-6-sol", mode: "exact" },
    { provider: "openrouter", model: "openai/gpt-6-sol", mode: "exact" },
    { provider: "requesty", model: "openai/gpt-6-sol", mode: "exact" },
    { provider: "orcarouter", model: "openai/gpt-6-sol", mode: "exact" },
    { provider: "xkiro", model: "openai/gpt-6-sol", mode: "exact" },
  ],
  "groq/openai/gpt-oss-120b": [
    { provider: "groq", model: "openai/gpt-oss-120b", mode: "exact" },
    { provider: "openrouter", model: "openai/gpt-oss-120b", mode: "exact" },
    {
      provider: "requesty",
      model: "groq/openai/gpt-oss-120b",
      mode: "exact",
    },
  ],
  "groq/openai/gpt-oss-20b": [
    { provider: "groq", model: "openai/gpt-oss-20b", mode: "exact" },
    { provider: "openrouter", model: "openai/gpt-oss-20b", mode: "exact" },
    {
      provider: "requesty",
      model: "groq/openai/gpt-oss-20b",
      mode: "exact",
    },
  ],
  "google/gemini-4-argon": [
    { provider: "lovable", model: "google/gemini-4-argon", mode: "exact" },
    { provider: "openrouter", model: "google/gemini-4-argon", mode: "exact" },
    { provider: "requesty", model: "vertex/gemini-4-argon", mode: "exact" },
    { provider: "orcarouter", model: "google/gemini-4-argon", mode: "exact" },
    { provider: "xkiro", model: "google/gemini-4-argon", mode: "exact" },
  ],
  "google/gemini-3.8-flash": [
    { provider: "lovable", model: "google/gemini-3.8-flash", mode: "exact" },
    {
      provider: "openrouter",
      model: "google/gemini-3.8-flash",
      mode: "exact",
    },
    { provider: "requesty", model: "vertex/gemini-3.8-flash", mode: "exact" },
    {
      provider: "orcarouter",
      model: "google/gemini-3.8-flash",
      mode: "exact",
    },
    { provider: "xkiro", model: "google/gemini-3.8-flash", mode: "exact" },
  ],
  "requesty/anthropic/claude-sonnet-4.6": [
    {
      provider: "requesty",
      model: "anthropic/claude-sonnet-4-6",
      mode: "exact",
    },
    {
      provider: "openrouter",
      model: "anthropic/claude-sonnet-4.6",
      mode: "exact",
    },
    {
      provider: "orcarouter",
      model: "anthropic/claude-sonnet-4.6",
      mode: "exact",
    },
    { provider: "xkiro", model: "anthropic/claude-sonnet-4.6", mode: "exact" },
  ],
  "requesty/anthropic/claude-opus-4.6": [
    {
      provider: "requesty",
      model: "anthropic/claude-opus-4-6",
      mode: "exact",
    },
    {
      provider: "openrouter",
      model: "anthropic/claude-opus-4.6",
      mode: "exact",
    },
    {
      provider: "orcarouter",
      model: "anthropic/claude-opus-4.6",
      mode: "exact",
    },
    { provider: "xkiro", model: "anthropic/claude-opus-4.6", mode: "exact" },
  ],
  "requesty/deepseek/deepseek-reasoner": [
    {
      provider: "requesty",
      model: "deepseek/deepseek-reasoner",
      mode: "exact",
    },
    {
      provider: "orcarouter",
      model: "deepseek/deepseek-reasoner",
      mode: "exact",
    },
  ],
  "requesty/deepseek/deepseek-chat": [
    { provider: "requesty", model: "deepseek/deepseek-chat", mode: "exact" },
    { provider: "openrouter", model: "deepseek/deepseek-chat", mode: "exact" },
    { provider: "orcarouter", model: "deepseek/deepseek-chat", mode: "exact" },
  ],
  "orcarouter/qwen/qwen3.8-max": [
    { provider: "orcarouter", model: "qwen/qwen3.8-max", mode: "exact" },
    { provider: "requesty", model: "alibaba/qwen3.8-max", mode: "exact" },
    { provider: "xkiro", model: "qwen/qwen3.8-max", mode: "exact" },
  ],
  "requesty/xai/grok-4": [
    { provider: "requesty", model: "xai/grok-4", mode: "exact" },
  ],
  "groq/llama-3.3-70b-versatile": [
    { provider: "groq", model: "llama-3.3-70b-versatile", mode: "exact" },
  ],
  "requesty/mistral/mistral-large-4": [
    { provider: "requesty", model: "mistral/mistral-large-4", mode: "exact" },
    {
      provider: "openrouter",
      model: "mistralai/mistral-large-4-0",
      mode: "exact",
    },
  ],
  "cohere/command-a-03-2025": [
    { provider: "cohere", model: "command-a-03-2025", mode: "exact" },
  ],
};

/** Toutes les routes configurées/possibles pour un modèle, dans l'ordre. */
export function routesForModel(catalogId: string): ModelRouteSpec[] {
  if (isAutoModel(catalogId)) return autoRouteSpecs(catalogId);

  const explicit = VERIFIED_ROUTES[catalogId];
  if (explicit) return explicit;

  const slash = catalogId.indexOf("/");
  if (slash === -1) return [];
  const prefix = catalogId.slice(0, slash);
  const rest = catalogId.slice(slash + 1);

  switch (prefix) {
    case "openrouter":
      return [
        {
          provider: "openrouter",
          model: openRouterModelId(rest),
          mode: "exact",
        },
      ];
    case "xkiro":
      return [{ provider: "xkiro", model: xkiroModelId(rest), mode: "exact" }];
    case "orcarouter":
      return [
        {
          provider: "orcarouter",
          model: orcaRouterModelId(rest),
          mode: "exact",
        },
      ];
    case "requesty":
      return [
        {
          provider: "requesty",
          model: requestyModelId(rest),
          mode: "exact",
        },
      ];
    case "groq":
      return [{ provider: "groq", model: rest, mode: "exact" }];
    case "cohere":
      return [{ provider: "cohere", model: rest, mode: "exact" }];
    default:
      return [];
  }
}

/** Passerelles gratuites sans clé côté serveur. */
const KEYLESS_PROVIDERS = new Set<AiProviderId>([
  "flm",
  "grexlabs",
  "pollinations",
]);

export function isProviderConfigured(
  provider: AiProviderId,
  env: EnvLike = process.env,
): boolean {
  if (KEYLESS_PROVIDERS.has(provider)) return true;
  const keyEnv = PROVIDER_KEY_ENV[provider];
  if (!keyEnv) return false;
  return Boolean(env[keyEnv]?.trim());
}

/** Routes réellement utilisables avec les clés présentes côté serveur. */
export function resolveRoutes(
  catalogId: string,
  env: EnvLike = process.env,
): ModelRouteSpec[] {
  return routesForModel(catalogId).filter((route) =>
    isProviderConfigured(route.provider, env),
  );
}

/** Disponibilité publique de chaque modèle du catalogue (sans aucun secret). */
export function modelAvailability(
  env: EnvLike = process.env,
): Record<string, ModelAvailability> {
  const availability: Record<string, ModelAvailability> = {};
  for (const model of BUILTIN_MODELS) {
    const specs = routesForModel(model.id);
    const routes: ModelRoutePublic[] = specs.map((spec) => ({
      provider: spec.provider,
      providerLabel: PROVIDER_LABELS[spec.provider],
      model: spec.model,
      configured: isProviderConfigured(spec.provider, env),
    }));
    const active = routes.find((route) => route.configured);
    const mode: ModelRouteMode = specs[0]?.mode ?? "exact";
    const providers = Array.from(
      new Set(specs.map((spec) => PROVIDER_LABELS[spec.provider])),
    );
    availability[model.id] = {
      mode,
      available: Boolean(active),
      ...(active
        ? {
            activeProvider: active.provider,
            activeProviderLabel: active.providerLabel,
            activeModel: active.model,
          }
        : {
            reason:
              specs.length === 0
                ? "Aucune route vérifiée pour ce modèle."
                : `Aucune passerelle configurée sur le serveur pour ce modèle (routes vérifiées : ${providers.join(", ")}). Choisis un modèle Auto ou ajoute une clé côté serveur.`,
          }),
      routes,
    };
  }
  return availability;
}

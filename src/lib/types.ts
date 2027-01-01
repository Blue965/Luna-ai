/**
 * Types partagés entre le client et le serveur.
 * Aucun import serveur ici — ce fichier est importable côté client.
 */
import type { DailyCredits } from "./credits";
import { parseByokModelId, type ByokModelId } from "./ai-providers";
import { parseChatGptModelId, type ChatGptModelId } from "./chatgpt-models";

export type AssistantType = "atelier" | "clinique" | "gameplay" | "mission";

export type ScriptType = "Script" | "LocalScript" | "ModuleScript";

export type ScriptLevel = "debutant" | "intermediaire" | "avance";

export type ScriptFocus =
  "general" | "securite" | "performance" | "pedagogique";

export type ViewId =
  | "landing"
  | "dashboard"
  | "mission"
  | "creations"
  | "atelier"
  | "clinique"
  | "historique"
  | "parametres";

/** Type de création visuelle (miniature de jeu ou item UGC). */
export type CreationKind = "thumbnail" | "ugc";

export type AiProviderId =
  | "lovable"
  | "xkiro"
  | "groq"
  | "requesty"
  | "orcarouter"
  | "cohere"
  | "openrouter"
  | "flm"
  | "grexlabs"
  | "pollinations"
  | "zai"
  | "openai"
  | "google"
  | "deepseek"
  | "anthropic"
  | "demo";

/** Marque d'un modèle IA (utilisée pour les logos de la palette). */
export type ModelBrand =
  | "openai"
  | "google"
  | "anthropic"
  | "deepseek"
  | "qwen"
  | "zhipu"
  | "xai"
  | "meta"
  | "mistral"
  | "cohere"
  | "groq"
  | "other";

/** Libellés lisibles des marques de modèles IA. */
export const MODEL_BRAND_LABELS: Record<ModelBrand, string> = {
  openai: "OpenAI",
  google: "Google Gemini",
  anthropic: "Anthropic Claude",
  deepseek: "DeepSeek",
  qwen: "Qwen · Alibaba",
  zhipu: "Z.ai · GLM",
  xai: "xAI",
  meta: "Meta",
  mistral: "Mistral AI",
  cohere: "Cohere",
  groq: "Groq",
  other: "Autres modèles",
};

export interface BuiltinModel {
  id: string;
  label: string;
  note: string;
  brand: ModelBrand;
  provider: string;
  tag?: string;
}

/** Préférences d'interface stockées côté compte (JSON). */
const CORE_MODELS = [
  {
    id: "openai/gpt-6-astra",
    label: "GPT-6 Astra",
    note: "Le plus fort pour le code, les UI et les systèmes complexes.",
    brand: "openai",
    provider: "Luna Gateway",
    tag: "Recommandé",
  },
  {
    id: "requesty/gpt-6-luna",
    label: "GPT-6 Luna",
    note: "Le modèle phare de Luna pour les jeux complexes et créatifs.",
    brand: "openai",
    provider: "Requesty",
    tag: "Créatif",
  },
  {
    id: "openai/gpt-6-sol",
    label: "GPT-6 Sol",
    note: "Équilibré et rapide pour les missions du quotidien.",
    brand: "openai",
    provider: "Luna Gateway",
    tag: "Équilibré",
  },
  {
    id: "groq/openai/gpt-oss-120b",
    label: "GPT OSS 120B",
    note: "Très rapide et excellent pour le code, via Groq.",
    brand: "openai",
    provider: "Groq",
    tag: "Rapide",
  },
  {
    id: "groq/openai/gpt-oss-20b",
    label: "GPT OSS 20B",
    note: "Ultra rapide pour les tâches simples, via Groq.",
    brand: "openai",
    provider: "Groq",
    tag: "Ultra rapide",
  },
  {
    id: "google/gemini-4-argon",
    label: "Gemini 4 Argon",
    note: "Très fort sur les gros scripts et les architectures ambitieuses.",
    brand: "google",
    provider: "Luna Gateway",
    tag: "Puissant",
  },
  {
    id: "google/gemini-3.8-flash",
    label: "Gemini 3.8 Flash",
    note: "Le plus rapide pour les relances et les petites tâches.",
    brand: "google",
    provider: "Luna Gateway",
    tag: "Rapide",
  },
  {
    id: "requesty/anthropic/claude-sonnet-4.6",
    label: "Claude Sonnet 4.6",
    note: "Excellent en code, architecture et explications claires.",
    brand: "anthropic",
    provider: "Requesty",
    tag: "Raisonnement",
  },
  {
    id: "requesty/anthropic/claude-opus-4.6",
    label: "Claude Opus 4.6",
    note: "Le plus capable de la famille Claude pour les projets complexes.",
    brand: "anthropic",
    provider: "Requesty",
    tag: "Premium",
  },
  {
    id: "requesty/deepseek/deepseek-reasoner",
    label: "DeepSeek Reasoner",
    note: "Fort en logique, maths et génération de code.",
    brand: "deepseek",
    provider: "Requesty",
    tag: "Raisonnement",
  },
  {
    id: "requesty/deepseek/deepseek-chat",
    label: "DeepSeek Chat",
    note: "Polyvalent et très efficace pour les échanges rapides.",
    brand: "deepseek",
    provider: "Requesty",
    tag: "Efficace",
  },
  {
    id: "orcarouter/qwen/qwen3.8-max",
    label: "Qwen 3.8 Max",
    note: "Puissant pour le code et les jeux, via OrcaRouter.",
    brand: "qwen",
    provider: "OrcaRouter",
    tag: "Code",
  },
  {
    id: "requesty/xai/grok-4",
    label: "Grok 4",
    note: "Réactif et direct, idéal pour brainstormer.",
    brand: "xai",
    provider: "Requesty",
    tag: "Temps réel",
  },
  {
    id: "groq/llama-3.3-70b-versatile",
    label: "Llama 3.3 70B",
    note: "Open-weight polyvalent et ultra rapide sur Groq.",
    brand: "meta",
    provider: "Groq",
    tag: "Rapide",
  },
  {
    id: "requesty/mistral/mistral-large-4",
    label: "Mistral Large 4",
    note: "Efficace, rapide et respectueux de la vie privée.",
    brand: "mistral",
    provider: "Requesty",
    tag: "Européen",
  },
  {
    id: "cohere/command-a-03-2025",
    label: "Command A",
    note: "Raisonnement et systèmes, via Cohere.",
    brand: "cohere",
    provider: "Cohere",
    tag: "Systèmes",
  },
] as const satisfies readonly BuiltinModel[];

/**
 * Modèles gratuits de tous les gateways, avec un identifiant de palette
 * suffixé `:free`. Le serveur normalise l'identifiant réel attendu par
 * chaque fournisseur (certains gardent `:free`, d'autres non).
 * Format : [id, label, brand, provider, note?]
 */
const FREE_MODEL_ROWS = [
  // Passerelles gratuites sans clé.
  [
    "flm/auto:free",
    "FLM Auto",
    "other",
    "FLM",
    "Passerelle gratuite sans clé, toujours disponible en repli.",
  ],
  [
    "grexlabs/auto:free",
    "GrexLabs Auto",
    "other",
    "GrexLabs",
    "Modèle gratuit GrexLabs, accessible sans clé côté navigateur.",
  ],
  [
    "pollinations/text:free",
    "Pollinations Texte",
    "other",
    "Pollinations",
    "Repli texte gratuit Pollinations, sans clé ni compte.",
  ],

  // OpenRouter : tous les modèles texte gratuits actuels.
  [
    "openrouter/z-ai/glm-5.3:free",
    "GLM 5.3",
    "zhipu",
    "OpenRouter",
    "Raisonnement open-weight gratuit, sans clé à fournir.",
  ],
  ["openrouter/~z-ai/glm-latest:free", "GLM Latest", "zhipu", "OpenRouter"],
  [
    "openrouter/google/gemma-4-31b-it:free",
    "Gemma 4 31B",
    "google",
    "OpenRouter",
    "Léger et gratuit pour les tâches rapides, sans clé.",
  ],
  [
    "openrouter/google/gemma-4-26b-a4b-it:free",
    "Gemma 4 26B A4B",
    "google",
    "OpenRouter",
  ],
  [
    "openrouter/prime-intellect/intellect-4:free",
    "Intellect 4",
    "other",
    "OpenRouter",
  ],
  ["openrouter/scaledown/toolcall:free", "Toolcall", "other", "OpenRouter"],
  [
    "openrouter/~recursive/flint-latest:free",
    "Flint Latest",
    "other",
    "OpenRouter",
  ],
  ["openrouter/recursive/flint-v1.1:free", "Flint 1.1", "other", "OpenRouter"],
  ["openrouter/liquid/lfm-3-1.7b:free", "LFM3 1.7B", "other", "OpenRouter"],
  [
    "openrouter/nvidia/nemotron-3.5-lightning:free",
    "Nemotron 3.5 Lightning",
    "other",
    "OpenRouter",
  ],
  [
    "openrouter/nvidia/nemotron-3.5-super-vl:free",
    "Nemotron 3.5 Super VL",
    "other",
    "OpenRouter",
  ],
  [
    "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free",
    "Nemotron 3 Ultra 550B",
    "other",
    "OpenRouter",
  ],
  [
    "openrouter/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "Nemotron 3 Nano Omni",
    "other",
    "OpenRouter",
  ],
  [
    "openrouter/openrouter/free:free",
    "OpenRouter Free Router",
    "other",
    "OpenRouter",
    "Sélection automatique d'un modèle gratuit par OpenRouter.",
  ],

  // xKiro : tous les modèles gratuits.
  [
    "xkiro/qwen/qwen3.8-max:free",
    "Qwen 3.8 Max Free",
    "qwen",
    "xKiro",
    "Gratuit et puissant pour le code, via xKiro.",
  ],
  [
    "xkiro/qwen/qwen3.8-omni-flash:free",
    "Qwen 3.8 Omni Flash",
    "qwen",
    "xKiro",
  ],
  [
    "xkiro/qwen/qwen3.8-max-preview:free",
    "Qwen 3.8 Max Preview",
    "qwen",
    "xKiro",
  ],
  ["xkiro/qwen/qwen3.7-max:free", "Qwen 3.7 Max", "qwen", "xKiro"],
  ["xkiro/qwen/qwen3.7-plus:free", "Qwen 3.7 Plus", "qwen", "xKiro"],
  ["xkiro/qwen/qwen3.7-flash:free", "Qwen 3.7 Flash", "qwen", "xKiro"],
  ["xkiro/qwen/qwen3.6-plus:free", "Qwen 3.6 Plus", "qwen", "xKiro"],
  [
    "xkiro/qwen/qwen3.6-max-preview:free",
    "Qwen 3.6 Max Preview",
    "qwen",
    "xKiro",
  ],
  ["xkiro/qwen/qwen3.6-27b:free", "Qwen 3.6 27B", "qwen", "xKiro"],
  ["xkiro/qwen/qwen3.5-plus:free", "Qwen 3.5 Plus", "qwen", "xKiro"],
  ["xkiro/qwen/qwen3.5-omni-plus:free", "Qwen 3.5 Omni Plus", "qwen", "xKiro"],
  ["xkiro/qwen/qwen3.6-35b-a3b:free", "Qwen 3.6 35B A3B", "qwen", "xKiro"],
  ["xkiro/qwen/qwen3.5-flash:free", "Qwen 3.5 Flash", "qwen", "xKiro"],
  ["xkiro/qwen/qwen3.5-397b-a17b:free", "Qwen 3.5 397B A17B", "qwen", "xKiro"],
  [
    "xkiro/qwen/qwen3.5-omni-flash:free",
    "Qwen 3.5 Omni Flash",
    "qwen",
    "xKiro",
  ],
  ["xkiro/qwen/qwen3-max:free", "Qwen 3 Max", "qwen", "xKiro"],
  [
    "xkiro/qwen/qwen-plus-2025-07-28:free",
    "Qwen Plus 2025-07-28",
    "qwen",
    "xKiro",
  ],
  ["xkiro/qwen/qwen3-coder-plus:free", "Qwen 3 Coder Plus", "qwen", "xKiro"],
  ["xkiro/qwen/qwen3-vl-plus:free", "Qwen 3 VL Plus", "qwen", "xKiro"],
  ["xkiro/qwen/qwen3-omni-flash:free", "Qwen 3 Omni Flash", "qwen", "xKiro"],
  ["xkiro/stealth/glyph-cluster:free", "Glyph Cluster", "other", "xKiro"],
  ["xkiro/stealth/iceman:free", "Iceman", "other", "xKiro"],
  [
    "xkiro/reflection/beam-contributor:free",
    "Beam Contributor",
    "other",
    "xKiro",
  ],
  ["xkiro/recursive/flint-v1.1:free", "Flint 1.1", "other", "xKiro"],
  [
    "xkiro/sensenova/sensenova-6.8-flash-lite:free",
    "SenseNova 6.8 Flash Lite",
    "other",
    "xKiro",
  ],
  ["xkiro/cohere/command-a-plus:free", "Command A Plus", "cohere", "xKiro"],
  ["xkiro/cohere/north-mini-code:free", "North Mini Code", "cohere", "xKiro"],
  [
    "xkiro/cohere/command-a-reasoning:free",
    "Command A Reasoning",
    "cohere",
    "xKiro",
  ],
  ["xkiro/cohere/command-a-vision:free", "Command A Vision", "cohere", "xKiro"],
  ["xkiro/cohere/command-a:free", "Command A", "cohere", "xKiro"],
  [
    "xkiro/cohere/command-a-translate:free",
    "Command A Translate",
    "cohere",
    "xKiro",
  ],
  [
    "xkiro/cohere/north-small-translate:free",
    "North Small Translate",
    "cohere",
    "xKiro",
  ],
  [
    "xkiro/cohere/command-r-plus-08-2024:free",
    "Command R Plus 08-2024",
    "cohere",
    "xKiro",
  ],
  [
    "xkiro/cohere/command-r-08-2024:free",
    "Command R 08-2024",
    "cohere",
    "xKiro",
  ],
  [
    "xkiro/cohere/command-r7b-12-2024:free",
    "Command R7B 12-2024",
    "cohere",
    "xKiro",
  ],
  ["xkiro/cohere/aya-expanse-32b:free", "Aya Expanse 32B", "cohere", "xKiro"],
  ["xkiro/cohere/aya-vision-32b:free", "Aya Vision 32B", "cohere", "xKiro"],
  ["xkiro/cohere/tiny-aya-global:free", "Tiny Aya Global", "cohere", "xKiro"],
  ["xkiro/cohere/tiny-aya-earth:free", "Tiny Aya Earth", "cohere", "xKiro"],
  ["xkiro/cohere/tiny-aya-fire:free", "Tiny Aya Fire", "cohere", "xKiro"],
  ["xkiro/cohere/tiny-aya-water:free", "Tiny Aya Water", "cohere", "xKiro"],

  // OrcaRouter : modèles gratuits.
  [
    "orcarouter/orcarouter/free:free",
    "OrcaRouter Free",
    "other",
    "OrcaRouter",
    "Sélection automatique du routeur gratuit OrcaRouter.",
  ],
  [
    "orcarouter/deepseek/deepseek-v4.1-flash-1214-free:free",
    "DeepSeek V4.1 Flash 1214",
    "deepseek",
    "OrcaRouter",
  ],
  [
    "orcarouter/z-ai/glm-5.3-flash-free:free",
    "GLM 5.3 Flash",
    "zhipu",
    "OrcaRouter",
    "Gratuit, rapide et polyvalent pour les tâches courantes.",
  ],

  // Requesty : modèles à tarif nul.
  [
    "requesty/google/gemma-4-31b-it:free",
    "Gemma 4 31B",
    "google",
    "Requesty",
    "Modèle Google gratuit, repli intelligent.",
  ],
  [
    "requesty/nvidia/nemotron-3.5-lightning-30b-a3b:free",
    "Nemotron 3.5 Lightning",
    "other",
    "Requesty",
  ],
  [
    "requesty/nvidia/nemotron-3-ultra-550b-a55b:free",
    "Nemotron 3 Ultra 550B",
    "other",
    "Requesty",
  ],
  [
    "requesty/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
    "Nemotron 3 Nano Omni",
    "other",
    "Requesty",
  ],
] as const satisfies readonly (readonly [
  string,
  string,
  ModelBrand,
  string,
  string?,
])[];

type FreeModelRow = (typeof FREE_MODEL_ROWS)[number];

export type BuiltinModelId =
  (typeof CORE_MODELS)[number]["id"] | FreeModelRow[0];

export const BUILTIN_MODELS: readonly (BuiltinModel & {
  id: BuiltinModelId;
})[] = [
  ...CORE_MODELS,
  ...FREE_MODEL_ROWS.map(([id, label, brand, provider, note]) => ({
    id,
    label,
    note:
      note ??
      `Modèle gratuit via ${provider}, sélectionnable avec le suffixe :free sans clé côté navigateur.`,
    brand,
    provider,
    tag: "Gratuit",
  })),
];
export const DEFAULT_BUILTIN_MODEL: BuiltinModelId = "openai/gpt-6-astra";

/**
 * Anciens identifiants retirés du catalogue car absents des listes `/models`
 * des passerelles. Les préférences déjà enregistrées sont migrées vers un
 * modèle vérifié de la même passerelle pour ne jamais casser un compte.
 */
export const LEGACY_MODEL_ALIASES = {
  "openrouter/scaledown/toolcall-fast:free":
    "openrouter/scaledown/toolcall:free",
  "xkiro/meta/muse-ember-1.1:free": "xkiro/stealth/glyph-cluster:free",
  "xkiro/subquadratic/subq-savant-1.4:free": "xkiro/recursive/flint-v1.1:free",
} as const satisfies Record<string, BuiltinModelId>;

export type LegacyModelId = keyof typeof LEGACY_MODEL_ALIASES;

/** Retourne un identifiant valide du catalogue, en migrant les anciens IDs. */
export function normalizeBuiltinModelId(
  value: unknown,
): BuiltinModelId | undefined {
  if (typeof value !== "string") return undefined;
  if (BUILTIN_MODELS.some((model) => model.id === value)) {
    return value as BuiltinModelId;
  }
  return (LEGACY_MODEL_ALIASES as Record<string, BuiltinModelId | undefined>)[
    value
  ];
}

/**
 * Modèle sélectionnable : modèle intégré (catalogue), modèle personnel BYOK
 * ou modèle de l'abonnement ChatGPT (`chatgpt/<slug>`).
 */
export type UserModelId = BuiltinModelId | ByokModelId | ChatGptModelId;

/**
 * Valide un modèle enregistré dans les préférences : modèle intégré (avec
 * migration des anciens IDs), modèle `byok/<fournisseur>/<modèle>` ou modèle
 * `chatgpt/<slug>` de l'abonnement ChatGPT (Luna Desktop).
 * La présence réelle de la clé du fournisseur est vérifiée côté serveur.
 */
export function normalizeUserModelId(value: unknown): UserModelId | undefined {
  const builtin = normalizeBuiltinModelId(value);
  if (builtin) return builtin;
  if (typeof value !== "string") return undefined;
  if (parseByokModelId(value)) return value as ByokModelId;
  if (parseChatGptModelId(value)) return value as ChatGptModelId;
  return undefined;
}

/** Modèles « Auto » : c'est la passerelle qui choisit le modèle final. */
const AUTO_MODEL_IDS = new Set<string>([
  "flm/auto:free",
  "grexlabs/auto:free",
  "pollinations/text:free",
  "openrouter/openrouter/free:free",
  "orcarouter/orcarouter/free:free",
]);

export function isAutoModel(id: string): boolean {
  return AUTO_MODEL_IDS.has(id) || /\/auto(?::free)?$/.test(id);
}

/** Mode d'une route : modèle exact demandé ou choix délégué à la passerelle. */
export type ModelRouteMode = "exact" | "auto";

/** Route publique (sans secret) vérifiée pour un modèle du catalogue. */
export interface ModelRoutePublic {
  provider: AiProviderId;
  providerLabel: string;
  /** Identifiant réellement envoyé à la passerelle (null = aucun modèle envoyé). */
  model: string | null;
  /** Vrai si la clé serveur (ou l'absence de clé pour un service gratuit) est prête. */
  configured: boolean;
}

/** Disponibilité d'un modèle du catalogue, calculée côté serveur. */
export interface ModelAvailability {
  mode: ModelRouteMode;
  available: boolean;
  /** Première route configurée qui sera essayée. */
  activeProvider?: AiProviderId;
  activeProviderLabel?: string;
  activeModel?: string | null;
  routes: ModelRoutePublic[];
  reason?: string;
}

/** Traçabilité du modèle réellement utilisé pour une réponse. */
export interface ModelUsage {
  /** Identifiant du modèle choisi dans la palette Luna. */
  requestedModel: string;
  requestedLabel: string;
  mode: ModelRouteMode;
  /** Passerelle qui a répondu. */
  provider: AiProviderId;
  providerLabel: string;
  /** Identifiant envoyé à la passerelle (null pour Pollinations : aucun id envoyé). */
  sentModel: string | null;
  /** Modèle réellement servi s'il est identifiable dans la réponse. */
  servedModel: string | null;
  /** Vrai si une autre route que celle attendue pour ce modèle a répondu. */
  fallback: boolean;
  /** Passerelles essayées avant celle qui a répondu. */
  failedProviders?: string[];
  /** Explication lisible du repli (passerelle d'origine non configurée ou en échec). */
  fallbackReason?: string;
}

/** Consigne personnelle apprise par Luna pour un compte. */
export interface LunaLesson {
  id: string;
  text: string;
  createdAt: string;
}

/** Mémoire d'apprentissage personnelle de Luna (stockée dans les préférences). */
export interface LunaLearning {
  lessons: LunaLesson[];
  useful: number;
  notUseful: number;
}

export const LUNA_MAX_LESSONS = 24;
export const LUNA_LESSON_MAX_LENGTH = 280;

export interface UserPreferences {
  defaultLevel: ScriptLevel;
  defaultScriptType: ScriptType;
  defaultFocus: ScriptFocus;
  detailLevel: "concis" | "detaille";
  reduceMotion: boolean;
  /** Modèle Luna choisi : modèle intégré, `byok/…` ou `chatgpt/…` (abonnement ChatGPT). */
  builtinModel?: UserModelId;
  /** Consignes personnelles et retours utilisés pour personnaliser les réponses. */
  lunaLearning?: LunaLearning;
  /** Compteur quotidien de crédits IA (champ réservé, géré côté serveur). */
  credits?: DailyCredits;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  defaultLevel: "intermediaire",
  defaultScriptType: "Script",
  defaultFocus: "general",
  detailLevel: "detaille",
  reduceMotion: false,
  lunaLearning: { lessons: [], useful: 0, notUseful: 0 },
};

/** Type de compte : Roblox (OAuth), email (custom) ou démo. */
export type AuthProvider = "roblox" | "email" | "demo";

export interface UserProfile {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  isDemo: boolean;
  robloxUserId: string | null;
  /** Comptes email uniquement — jamais le mot de passe. */
  email: string | null;
  authProvider: AuthProvider;
  /** Profil personnalisé. */
  bio: string | null;
  avatarColor: string | null;
  createdAt: string;
  preferences: UserPreferences;
}

export interface AppPublicConfig {
  unconfiguredModelPrefixes?: string[];
  /** Routes réellement disponibles par modèle (aucune clé n'y figure). */
  modelAvailability?: Record<string, ModelAvailability>;
  robloxOAuthConfigured: boolean;
  aiProvider: AiProviderId;
  version: string;
}

export interface ConversationSummary {
  id: string;
  assistantType: AssistantType;
  title: string;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface ConversationDetail extends ConversationSummary {
  messages: ConversationMessage[];
  meta?: Record<string, unknown> | null;
}

/** Résultat de l'Atelier Luau (JSON structuré renvoyé par le backend). */
export interface GenerationResult {
  conversationId: string;
  script: string;
  explication: string;
  emplacement: string;
  remarques: string[];
  provider: AiProviderId;
  demo: boolean;
  model?: ModelUsage;
}

/** Résultat de la Clinique du Code. */
export interface DiagnosisResult {
  conversationId: string;
  diagnostic: string;
  causeProbable: string;
  codeCorrige: string;
  explication: string;
  emplacement: string;
  conseils: string[];
  provider: AiProviderId;
  demo: boolean;
  model?: ModelUsage;
}

export interface UserStats {
  generations: number;
  bugs: number;
  gameplay: number;
  missions: number;
  total: number;
  recent: ConversationSummary[];
}

/* ------------------------------------------------------------------ */
/* Chat Luna (Mission) — outils Roblox Studio + plan d'action          */
/* ------------------------------------------------------------------ */

/** Statut d'une étape d'un plan d'action. */
export type PlanStepStatus = "en_attente" | "en_cours" | "terminee" | "echouee";

export interface PlanStep {
  description: string;
  status: PlanStepStatus;
  note?: string;
}

/** Statut global d'un plan : proposé → accepté/refusé → terminé. */
export type PlanStatus =
  "proposed" | "accepted" | "refused" | "completed" | "cancelled";

export interface ActionPlanView {
  id: string;
  conversationId: string;
  title: string;
  steps: PlanStep[];
  status: PlanStatus;
  createdAt: string;
  updatedAt: string;
}

/** Activité d'outil visible dans le fil (ex. « Recherche de tes jeux Roblox… »). */
export interface MissionActivity {
  id: string;
  tool: string;
  label: string;
  detail?: string;
  status: "running" | "ok" | "error";
  /** Horodatage serveur, présent dans le polling en direct. */
  createdAt?: string;
}

export interface GameExportView {
  id: string;
  title: string;
  fileName: string;
  scriptCount: number;
  partCount: number;
  createdAt: string;
}

/** Capture d'écran prise par Luna sur la machine de l'utilisateur. */
export interface ScreenCapture {
  mimeType: string;
  /** Data URL PNG affichable directement (jamais persistée en base). */
  dataUrl: string;
  width: number;
  height: number;
  source: string;
  label?: string;
}

/** Réponse de POST /api/ai/mission. */
export interface MissionChatResponse {
  conversationId: string;
  reply: string;
  plans: ActionPlanView[];
  activity: MissionActivity[];
  games: GameExportView[];
  /** Captures d'écran prises pendant ce tour (affichées dans la réponse). */
  captures?: ScreenCapture[];
  /** Plan en attente d'acceptation s'il y en a un (le plus récent). */
  pendingPlanId: string | null;
  provider: AiProviderId;
  demo: boolean;
  model?: ModelUsage;
}

export interface MissionHistoryMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  demo?: boolean;
}

/** Réponse de GET /api/ai/mission?conversationId=… (ou sans = dernier chat). */
export interface MissionHistory {
  conversationId: string | null;
  title: string | null;
  messages: MissionHistoryMessage[];
  plans: ActionPlanView[];
  games: GameExportView[];
}

/* ------------------------------------------------------------------ */
/* Pont Roblox Studio (MCP via Luna Desktop)                           */
/* ------------------------------------------------------------------ */

export interface StudioConnectionStatus {
  /** Un code de jumelage existe pour ce compte. */
  configured: boolean;
  pairingCode: string | null;
  /** Le pont Studio répond (dernier heartbeat < 30 s). */
  connected: boolean;
  placeName: string | null;
  placeId: number | null;
  lastSeenAt: string | null;
}

export interface StudioLogView {
  id: string;
  level: string;
  source: string | null;
  message: string;
  createdAt: string;
}

/** Jeu Roblox public renvoyé par /api/ai/mission (outil lister_jeux_roblox). */
export interface RobloxGameView {
  universeId: number;
  placeId: number;
  name: string;
  playing: number | null;
  visits: number | null;
  updated: string | null;
  iconUrl: string | null;
}

/** Réponse de POST /api/ai/creations (image générée). */
export interface CreationResult {
  id: string;
  kind: CreationKind;
  prompt: string;
  /** Prompt complet envoyé au modèle d'image (réutilisable tel quel). */
  fullPrompt: string;
  /** Image encodée en data URL (image/png ou image/jpeg). */
  image: string;
  createdAt: string;
}

export interface GameplayReply {
  conversationId: string;
  reply: string;
  provider: AiProviderId;
  demo: boolean;
  model?: ModelUsage;
}

export const ASSISTANT_META: Record<
  AssistantType,
  { label: string; description: string; icon: string }
> = {
  mission: {
    label: "Chat Luna",
    description:
      "Chat avec outils Roblox Studio, plan d'action accepté étape par étape.",
    icon: "bot",
  },
  atelier: {
    label: "Atelier Luau",
    description: "Génération de scripts propres, commentés et optimisés.",
    icon: "hammer",
  },
  clinique: {
    label: "Clinique du Code",
    description: "Analyse des erreurs Output et correction intelligente.",
    icon: "stethoscope",
  },
  gameplay: {
    label: "Économie & Gameplay",
    description: "Conception et équilibrage de systèmes de jeu.",
    icon: "gamepad",
  },
};

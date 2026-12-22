/**
 * Types partagés entre le client et le serveur.
 * Aucun import serveur ici — ce fichier est importable côté client.
 */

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
  | "economie"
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
  | "zai"
  | "openai"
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
  | "groq";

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
export const BUILTIN_MODELS = [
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
    id: "requesty/google/gemma-4-31b-it",
    label: "Gemma 4 31B",
    note: "Modèle Google gratuit, repli intelligent.",
    brand: "google",
    provider: "Requesty",
    tag: "Gratuit",
  },
  {
    id: "requesty/anthropic/claude-sonnet-4-5",
    label: "Claude Sonnet 4.5",
    note: "Excellent en code, architecture et explications claires.",
    brand: "anthropic",
    provider: "Requesty",
    tag: "Raisonnement",
  },
  {
    id: "requesty/anthropic/claude-opus-4-1",
    label: "Claude Opus 4.1",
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
    id: "xkiro/qwen/qwen3.8-max:free",
    label: "Qwen 3.8 Max Free",
    note: "Gratuit et puissant pour le code, via xKiro.",
    brand: "qwen",
    provider: "xKiro",
    tag: "Gratuit",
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
    id: "requesty/mistralai/mistral-large-3",
    label: "Mistral Large 3",
    note: "Efficace, rapide et respectueux de la vie privée.",
    brand: "mistral",
    provider: "Requesty",
    tag: "Européen",
  },
  {
    id: "orcarouter/z-ai/glm-5.3-flash-free",
    label: "GLM 5.3 Flash Free",
    note: "Gratuit, rapide et polyvalent pour les tâches courantes.",
    brand: "zhipu",
    provider: "OrcaRouter",
    tag: "Gratuit",
  },
  {
    id: "cohere/command-a-03-2025",
    label: "Command A",
    note: "Raisonnement et systèmes, via Cohere.",
    brand: "cohere",
    provider: "Cohere",
    tag: "Systèmes",
  },
  {
    id: "openrouter/deepseek/deepseek-r1:free",
    label: "DeepSeek R1 Free",
    note: "Raisonnement open-source gratuit, sans clé à fournir.",
    brand: "deepseek",
    provider: "OpenRouter",
    tag: "Gratuit",
  },
  {
    id: "openrouter/qwen/qwen3-coder:free",
    label: "Qwen3 Coder Free",
    note: "Spécialisé code, gratuit, sans clé à fournir.",
    brand: "qwen",
    provider: "OpenRouter",
    tag: "Gratuit",
  },
  {
    id: "openrouter/meta-llama/llama-3.3-70b-instruct:free",
    label: "Llama 3.3 70B Free",
    note: "Polyvalent open-weight gratuit, sans clé à fournir.",
    brand: "meta",
    provider: "OpenRouter",
    tag: "Gratuit",
  },
  {
    id: "openrouter/google/gemma-3-27b-it:free",
    label: "Gemma 3 27B Free",
    note: "Léger et gratuit pour les tâches rapides, sans clé.",
    brand: "google",
    provider: "OpenRouter",
    tag: "Gratuit",
  },
] as const satisfies readonly BuiltinModel[];
export type BuiltinModelId = (typeof BUILTIN_MODELS)[number]["id"];
export const DEFAULT_BUILTIN_MODEL: BuiltinModelId = "openai/gpt-6-astra";

export interface UserPreferences {
  defaultLevel: ScriptLevel;
  defaultScriptType: ScriptType;
  defaultFocus: ScriptFocus;
  detailLevel: "concis" | "detaille";
  reduceMotion: boolean;
  /** Modèle Luna intégré choisi pour les générations. */
  builtinModel?: BuiltinModelId;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  defaultLevel: "intermediaire",
  defaultScriptType: "Script",
  defaultFocus: "general",
  detailLevel: "detaille",
  reduceMotion: false,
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
}

export interface UserStats {
  generations: number;
  bugs: number;
  gameplay: number;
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

/** Réponse de POST /api/ai/mission. */
export interface MissionChatResponse {
  conversationId: string;
  reply: string;
  plans: ActionPlanView[];
  activity: MissionActivity[];
  games: GameExportView[];
  /** Plan en attente d'acceptation s'il y en a un (le plus récent). */
  pendingPlanId: string | null;
  provider: AiProviderId;
  demo: boolean;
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
/* Pont Roblox Studio (plugin officiel)                                */
/* ------------------------------------------------------------------ */

export interface StudioConnectionStatus {
  /** Un code de jumelage existe pour ce compte. */
  configured: boolean;
  pairingCode: string | null;
  /** Le plugin Studio répond (dernier heartbeat < 30 s). */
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

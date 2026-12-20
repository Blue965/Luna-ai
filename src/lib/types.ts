/**
 * Types partagés entre le client et le serveur.
 * Aucun import serveur ici — ce fichier est importable côté client.
 */

export type AssistantType = "atelier" | "clinique" | "gameplay" | "mission";

export type ScriptType = "Script" | "LocalScript" | "ModuleScript";

export type ScriptLevel = "debutant" | "intermediaire" | "avance";

export type ScriptFocus = "general" | "securite" | "performance" | "pedagogique";

export type ViewId =
  | "landing"
  | "dashboard"
  | "mission"
  | "atelier"
  | "clinique"
  | "economie"
  | "historique"
  | "parametres";

export type AiProviderId = "lovable" | "zai" | "openai" | "anthropic" | "openrouter" | "demo";

/** Statut OpenRouter (BYOK) exposé au client — jamais la clé elle-même. */
export interface UserOpenRouterStatus {
  configured: boolean;
  keyHint: string | null;
  defaultModel: string | null;
  verifiedAt: string | null;
  isFreeTier: boolean | null;
  usage: number | null;
  limit: number | null;
}

/** Préférences d'interface stockées côté compte (JSON). */
export const BUILTIN_MODELS = [
  { id: "openai/gpt-6-astra", label: "GPT-6 Astra", note: "Recommandé — le plus fort pour le code et les UI" },
  { id: "google/gemini-4-argon", label: "Gemini 4 Argon", note: "Très fort sur les gros scripts et systèmes complexes" },
  { id: "openai/gpt-6-sol", label: "GPT-6 Sol", note: "Équilibré, plus rapide" },
  { id: "google/gemini-3.8-flash", label: "Gemini 3.8 Flash", note: "Le plus rapide" },
] as const;
export type BuiltinModelId = (typeof BUILTIN_MODELS)[number]["id"];
export const DEFAULT_BUILTIN_MODEL: BuiltinModelId = "openai/gpt-6-astra";

export interface UserPreferences {
  defaultLevel: ScriptLevel;
  defaultScriptType: ScriptType;
  defaultFocus: ScriptFocus;
  detailLevel: "concis" | "detaille";
  reduceMotion: boolean;
  /** Modèle Luna intégré (utilisé seul ou en secours d'OpenRouter). */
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
  openrouter: UserOpenRouterStatus;
}

export interface AppPublicConfig {
  robloxOAuthConfigured: boolean;
  /** Chiffrement BYOK opérationnel (APP_SECRET résolue côté serveur). */
  byokCryptoConfigured: boolean;
  aiProvider: AiProviderId;
  version: string;
}

/** Modèle exposé par /api/openrouter/models. */
export interface OpenRouterModelView {
  id: string;
  name: string;
  contextLength: number | null;
  free: boolean;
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
export type PlanStatus = "proposed" | "accepted" | "refused" | "completed" | "cancelled";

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
    description: "Chat avec outils Roblox Studio, plan d'action accepté étape par étape.",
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

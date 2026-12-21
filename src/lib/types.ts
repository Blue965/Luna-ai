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
  | "creations"
  | "atelier"
  | "clinique"
  | "economie"
  | "historique"
  | "parametres";

/** Type de création visuelle (miniature de jeu ou item UGC). */
export type CreationKind = "thumbnail" | "ugc";

export type AiProviderId = "lovable" | "xkiro" | "groq" | "requesty" | "orcarouter" | "cohere" | "zai" | "openai" | "anthropic" | "demo";

/** Préférences d'interface stockées côté compte (JSON). */
export const BUILTIN_MODELS = [
  { id: "orcarouter/qwen/qwen3.8-max", label: "Qwen 3.8 Max", note: "OrcaRouter — puissant pour le code et les jeux" },
  { id: "orcarouter/z-ai/glm-5.3-flash-free", label: "GLM 5.3 Flash Free", note: "OrcaRouter — gratuit, rapide et polyvalent" },
  { id: "requesty/gpt-6-luna", label: "GPT-6 Luna", note: "Requesty — modèle phare pour les jeux complexes" },
  { id: "xkiro/qwen/qwen3.8-max:free", label: "Qwen 3.8 Max Free", note: "xKiro — gratuit, puissant pour le code" },
  { id: "groq/openai/gpt-oss-120b", label: "GPT OSS 120B", note: "Groq — très rapide, excellent pour le code" },
  { id: "groq/openai/gpt-oss-20b", label: "GPT OSS 20B", note: "Groq — ultra rapide pour les tâches simples" },
  { id: "requesty/google/gemma-4-31b-it", label: "Gemma 4 31B", note: "Requesty — modèle gratuit, repli intelligent" },
  { id: "cohere/command-a-03-2025", label: "Command A", note: "Cohere — raisonnement et systèmes" },
] as const;
export type BuiltinModelId = (typeof BUILTIN_MODELS)[number]["id"];
export const DEFAULT_BUILTIN_MODEL: BuiltinModelId = "orcarouter/qwen/qwen3.8-max";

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

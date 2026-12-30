/**
 * Agent du Chat Luna — boucle modèle ⇄ outils.
 *
 * Le modèle répond en JSON (protocole MISSION_SYSTEM_PROMPT) :
 *   {"action":"outil","outil":"…","args":{…},"message":"…"} → l'outil est
 *   exécuté côté serveur et son résultat est réinjecté, puis la boucle continue.
 *   {"action":"reponse","contenu":"…"} → tour terminé.
 *
 * La même boucle sert :
 *   1. au chat classique (POST /api/ai/mission) ;
 *   2. à l'exécution d'un plan accepté (POST /api/ai/mission/plan) ;
 *   3. aux modèles « chatgpt/<slug> » de Luna Desktop, où l'inférence est
 *      exécutée localement avec l'abonnement ChatGPT : `prepareMissionTurn` et
 *      `advanceMissionTurn` permettent alors d'avancer étape par étape entre
 *      deux requêtes HTTP, sans que les jetons ChatGPT touchent le serveur.
 */
import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";
import { extractJsonObject, callLuna, type AiMessage } from "@/server/provider";
import { getSystemPrompt } from "@/server/prompts";
import type { AiProviderId, LunaLearning, MissionActivity, ModelUsage } from "@/lib/types";
import { executeMissionTool, getAliveForUser, type ToolContext } from "@/server/tools";
import { desktopSupportsBlender } from "@/server/studio-bridge";
import { needsPlanProposal, type ThinkingMode } from "@/lib/mission-options";
import { parseQuestionnaire, type MissionQuestionnaire } from "@/lib/mission-questions";

const MAX_ITERATIONS = 30;
const MAX_TOOL_RESULT_CHARS = 6000;
const FALLBACK_REPLY =
  "Je n'ai pas pu terminer cette demande (trop d'étapes). Reformule ou découpe-la en plusieurs messages.";

/**
 * Extraction tolérante d'un appel d'outil : trouve le premier objet
 * {"action":…} dans du texte parasite et renvoie la sous-chaîne équilibrée
 * (comptage des accolades en respectant les chaînes et échappements).
 */
function extractActionJson(raw: string): string | null {
  const marker = raw.indexOf('{"action"');
  if (marker === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = marker; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return raw.slice(marker, i + 1);
    }
  }
  return null;
}

/**
 * Retire les éventuels objets JSON d'outil noyés dans une réponse finale —
 * l'utilisateur ne doit jamais voir du JSON de protocole dans le chat.
 */
function stripToolJson(text: string): string {
  let out = text;
  for (let guard = 0; guard < 6; guard++) {
    const index = out.indexOf('{"action"');
    if (index === -1) break;
    const balanced = extractActionJson(out.slice(index));
    if (!balanced) break;
    out = (out.slice(0, index) + out.slice(index + balanced.length)).trim();
  }
  return out;
}

export interface MissionTurnInput {
  userId: string;
  conversationId: string;
  /** Historique existant (sans le nouveau message), ordre chronologique. */
  history: AiMessage[];
  /** Nouveau message utilisateur (déjà nettoyé). */
  userMessage: string;
  /** Modèle intégré choisi dans les préférences. */
  builtinModel?: string;
  /** Consignes personnelles apprises par l'utilisateur. */
  learning?: LunaLearning | null;
  thinkingMode?: ThinkingMode;
  /** Mode Questions : Luna prépare un questionnaire avant d'agir. */
  questionMode?: boolean;
  /** Verified acceptance from the plan handler, not a client option. */
  acceptedPlan?: boolean;
}

export interface MissionTurnOutput {
  reply: string;
  activity: MissionActivity[];
  /** Questionnaires posés pendant ce tour (marqueurs persistés par le handler). */
  questionnaires: MissionQuestionnaire[];
  provider: AiProviderId;
  demo: boolean;
  /** Route et modèle réellement utilisés pour la dernière réponse du tour. */
  model?: ModelUsage;
}

export interface MissionTurnCallbacks {
  /** Fragments de la réponse finale en markdown naturel (jamais le JSON d'outil). */
  onDelta?: (text: string) => void;
  /** Outil terminé pendant le tour (progression live). */
  onActivity?: (activity: MissionActivity) => void;
}

/** État sérialisable d'un tour, utilisé par la boucle serveur et le mode desktop local. */
export interface MissionTurnState {
  userId: string;
  conversationId: string;
  systemPrompt: string;
  messages: AiMessage[];
  activity: MissionActivity[];
  questionnaires: MissionQuestionnaire[];
  iterations: number;
  done: boolean;
  reply: string;
  provider: AiProviderId;
  demo: boolean;
  model?: ModelUsage;
}

/* ------------------------------------------------------------------ */
/* Préparation et avancement d'un tour                                 */
/* ------------------------------------------------------------------ */

export async function prepareMissionTurn(
  input: MissionTurnInput,
): Promise<MissionTurnState> {
  // Contexte dynamique : l'état du pont Studio est injecté à chaque tour.
  const connection = await getAliveForUser(input.userId);
  const studioContext = connection
    ? `Pont Roblox Studio (Luna Desktop) : connecté au lieu « ${connection.placeName ?? "inconnu"} » (placeId ${connection.placeId ?? "?"}).`
    : "Pont Roblox Studio : NON connecté (les outils studio_* échoueront ; si nécessaire, explique la connexion via Luna Desktop et le bouton « Roblox Studio »).";
  const blenderContext =
    connection && desktopSupportsBlender(connection.studioVersion)
      ? "Blender MCP : disponible via Luna Desktop (outils blender_* ; mutations après plan accepté, Python libre après confirmation locale)."
      : "Blender MCP : NON connecté (les outils blender_* échoueront ; Luna Desktop 0.4.3+ avec `uvx blender-mcp` et l'add-on Blender MCP sur le port 9876 sont nécessaires).";
  const dateContext = `Date du jour : ${new Date().toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}.`;

  // Rappel déterministe pour les demandes de création/modification : le
  // premier outil DOIT être propose_plan (les modèles l'oublient parfois).
  // En mode Questions, Luna doit d'abord poser son questionnaire.
  const questionHint =
    input.questionMode === true
      ? "MODE QUESTIONS ACTIF : ton PREMIER appel d'outil doit être poser_questions (1 à 4 questions à choix, avec des options concrètes adaptées à la demande). Ne propose pas de plan et n'exécute rien avant que l'utilisateur ait coché ses réponses."
      : "";
  const planHint =
    input.questionMode !== true && needsPlanProposal(input.userMessage, input.acceptedPlan === true)
      ? "RAPPEL OBLIGATOIRE : cette demande implique de créer ou modifier quelque chose → ton PREMIER appel d'outil doit être propose_plan (ou poser_questions si des précisions indispensables manquent), AVANT de répondre. Ne rédige jamais le plan en markdown."
      : "";

  const skillContext = [
    ...input.history
      .filter((message) => message.role === "user")
      .slice(-4)
      .map((message) => message.content),
    input.userMessage,
  ].join("\n");
  const systemPrompt = getSystemPrompt("mission", skillContext, input.learning);

  return {
    userId: input.userId,
    conversationId: input.conversationId,
    systemPrompt,
    messages: [
      ...input.history,
      {
        role: "user",
        content: `${input.userMessage}\n\n[Contexte serveur] ${studioContext} ${blenderContext} ${dateContext}${questionHint ? ` ${questionHint}` : ""}${planHint ? ` ${planHint}` : ""}`,
      },
    ],
    activity: [],
    questionnaires: [],
    iterations: 0,
    done: false,
    reply: "",
    provider: "lovable",
    demo: false,
  };
}

export interface MissionStepResult {
  done: boolean;
  reply: string;
  /** Activités créées pendant cette étape uniquement. */
  newActivity: MissionActivity[];
}

/**
 * Traite une réponse modèle (JSON d'outil ou texte final) et met à jour
 * l'état du tour. Exécute l'outil demandé le cas échéant.
 */
export async function advanceMissionTurn(
  state: MissionTurnState,
  content: string,
  callbacks: { onActivity?: (activity: MissionActivity) => void } = {},
): Promise<MissionStepResult> {
  const ctx: ToolContext = { userId: state.userId, conversationId: state.conversationId };
  const iteration = state.iterations;
  state.iterations += 1;
  const newActivity: MissionActivity[] = [];

  let parsed = extractJsonObject<{
    action?: string;
    outil?: string;
    args?: Record<string, unknown>;
    message?: string;
    contenu?: string;
  }>(content);

  // Extraction tolérante : JSON d'outil noyé dans du texte parasite.
  if (!parsed?.action) {
    const balanced = extractActionJson(content);
    if (balanced) {
      try {
        parsed = JSON.parse(balanced) as typeof parsed;
      } catch {
        parsed = null;
      }
    }
  }

  // Un questionnaire attend une réponse : ne rien exécuter de plus ce tour.
  if (state.questionnaires.length > 0 && parsed?.action === "outil") {
    state.reply =
      "Réponds d'abord aux questions ci-dessous : je poursuis ensuite avec toi.";
    state.done = true;
    return { done: true, reply: state.reply, newActivity };
  }

  // Appel d'outil : exécution réelle + réinjection du résultat.
  if (parsed?.action === "outil" && typeof parsed.outil === "string") {
    const { outcome, activity: act } = await executeMissionTool(
      parsed.outil,
      parsed.args ?? {},
      ctx,
    );
    state.activity.push(act);
    newActivity.push(act);
    callbacks.onActivity?.(act);
    if (
      parsed.outil === "poser_questions" &&
      outcome.ok &&
      outcome.data &&
      typeof outcome.data === "object" &&
      "questionnaire" in outcome.data
    ) {
      const questionnaire = parseQuestionnaire(
        (outcome.data as { questionnaire?: unknown }).questionnaire,
      );
      if (questionnaire) state.questionnaires.push(questionnaire);
    }
    state.messages.push({
      role: "assistant",
      content: content.slice(0, 4000),
    });
    state.messages.push({
      role: "user",
      content: `[Résultat outil ${parsed.outil}] ${JSON.stringify(outcome.data ?? { succes: outcome.ok }).slice(0, parsed.outil === "studio_lire_script" ? 40_000 : MAX_TOOL_RESULT_CHARS)}`,
    });
    if (state.iterations >= MAX_ITERATIONS) {
      state.reply = FALLBACK_REPLY;
      state.done = true;
    }
    return { done: state.done, reply: state.reply, newActivity };
  }

  // Réponse finale : enveloppe JSON historique {"action":"reponse",…}.
  if (
    parsed?.action === "reponse" &&
    typeof parsed.contenu === "string" &&
    parsed.contenu.trim()
  ) {
    state.reply = parsed.contenu.trim();
    state.done = true;
    return { done: true, reply: state.reply, newActivity };
  }

  // Un appel d'outil a visiblement été tenté mais reste illisible :
  // un rappel strict, puis la boucle repart.
  if (content.includes('{"action"') && iteration < MAX_ITERATIONS - 1) {
    state.messages.push(
      { role: "assistant", content: content.slice(0, 4000) },
      {
        role: "user",
        content:
          '[SYSTÈME] Ton JSON d\'appel d\'outil était illisible. Renvoie UNIQUEMENT l\'objet JSON valide {"action":"outil","outil":"…","args":{…},"message":"…"}, sans AUCUN texte avant ou après, guillemets correctement échappés.',
      },
    );
    if (state.iterations >= MAX_ITERATIONS) {
      state.reply = FALLBACK_REPLY;
      state.done = true;
    }
    return { done: state.done, reply: state.reply, newActivity };
  }

  // Protocole hybride : tout texte qui n'est pas un appel d'outil est la
  // réponse finale en markdown, montrée telle quelle à l'utilisateur
  // (purge des éventuels objets JSON d'outil résiduels).
  state.reply = stripToolJson(content.trim()) || FALLBACK_REPLY;
  state.done = true;
  return { done: true, reply: state.reply, newActivity };
}

/* ------------------------------------------------------------------ */
/* Boucle principale (modèles servis côté serveur)                     */
/* ------------------------------------------------------------------ */

export async function runMissionTurn(
  input: MissionTurnInput,
  callbacks: MissionTurnCallbacks = {},
): Promise<MissionTurnOutput> {
  const state = await prepareMissionTurn(input);

  while (!state.done) {
    // Filtrage live : on retient le début du flux tant qu'on ne sait pas si
    // le modèle appelle un outil (JSON) ou rédige la réponse finale (markdown).
    // Seul le texte naturel est transmis en streaming au client.
    let probe = "";
    let streaming = false;
    let streamBlocked = false;
    const forwardDelta = (delta: string) => {
      if (!callbacks.onDelta || streamBlocked || !delta) return;
      probe += delta;
      const trimmed = probe.trimStart();
      if (!trimmed) return;
      if (!streaming) {
        if (trimmed.startsWith("{") || trimmed.startsWith("`") || probe.includes('{"action"')) {
          streamBlocked = true;
          return;
        }
        streaming = true;
        callbacks.onDelta(trimmed);
        return;
      }
      if (probe.includes('{"action"')) {
        streamBlocked = true;
        return;
      }
      callbacks.onDelta(delta);
    };
    const aiResult = await callLuna(
      state.systemPrompt,
      state.messages,
      input.builtinModel,
      input.thinkingMode ?? "standard",
      callbacks.onDelta ? forwardDelta : undefined,
      { userId: input.userId },
    );
    state.provider = aiResult.provider;
    state.demo = aiResult.demo;
    state.model = aiResult.model;
    await advanceMissionTurn(state, aiResult.content, { onActivity: callbacks.onActivity });
  }

  return {
    reply: state.reply || FALLBACK_REPLY,
    activity: state.activity,
    questionnaires: state.questionnaires,
    provider: state.provider,
    demo: state.demo,
    model: state.model,
  };
}

/**
 * Ajoute les marqueurs [[PLAN:id]] des plans créés pendant CE tour
 * à la fin de la réponse — le client les remplace par des cartes de plan.
 */
export async function appendNewPlanMarkers(
  conversationId: string,
  reply: string,
  since: Date,
): Promise<string> {
  const { data } = await supabaseAdmin
    .from("action_plans")
    .select("id")
    .eq("conversation_id", conversationId)
    .gte("created_at", since.toISOString())
    .order("created_at", { ascending: true });
  const newPlans = data ?? [];
  if (newPlans.length === 0) return reply;
  return reply + "\n\n" + newPlans.map((p) => `[[PLAN:${p.id}]]`).join("\n\n");
}

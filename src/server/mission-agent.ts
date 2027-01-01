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
import type { AiProviderId, LunaLearning, MissionActivity, ModelUsage, ScreenCapture } from "@/lib/types";
import { executeMissionTool, getAliveForUser, type ToolContext } from "@/server/tools";
import { desktopSupportsBlender, desktopSupportsScreenCapture } from "@/server/studio-bridge";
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
  // Ne laisse jamais de bloc de code vide ou de JSON d'outil résiduel.
  out = out
    .replace(/```(?:json)?\s*```/gi, "")
    .replace(/^\s*```(?:json)?\s*$/gim, "")
    .trim();
  return out;
}

/** Signature stable d'un appel d'outil pour détecter les boucles. */
export function toolSignature(tool: string, args: Record<string, unknown>): string {
  const keys = Object.keys(args).sort();
  try {
    return `${tool}:${JSON.stringify(args, keys)}`;
  } catch {
    return `${tool}:${JSON.stringify(Object.fromEntries(keys.map((key) => [key, String((args as Record<string, unknown>)[key])])))}`;
  }
}

function safeToolArgs(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function sanitizeToolResult(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value;
  const record = value as Record<string, unknown>;
  if (!("capture" in record)) return value;
  const capture = record.capture;
  if (!capture || typeof capture !== "object") return value;
  const { dataUrl: _dataUrl, ...meta } = capture as Record<string, unknown>;
  return { ...record, capture: { ...meta, affichee: true } };
}

function captureFromToolData(value: unknown): ScreenCapture | null {
  if (!value || typeof value !== "object") return null;
  const capture = (value as { capture?: unknown }).capture;
  if (!capture || typeof capture !== "object") return null;
  const record = capture as Record<string, unknown>;
  if (
    typeof record.dataUrl !== "string" ||
    !/^data:image\/(png|jpe?g|webp);base64,/i.test(record.dataUrl)
  ) {
    return null;
  }
  return {
    mimeType:
      typeof record.mimeType === "string" ? record.mimeType : "image/png",
    dataUrl: record.dataUrl,
    width: typeof record.width === "number" ? record.width : 0,
    height: typeof record.height === "number" ? record.height : 0,
    source: typeof record.source === "string" ? record.source : "Capture",
    ...(typeof record.label === "string" ? { label: record.label } : {}),
  };
}

export interface MissionTurnInput {
  userId: string;
  conversationId: string;
  /** Historique existant (sans le nouveau message), ordre chronologique. */
  history: AiMessage[];
  /** Nouveau message utilisateur (déjà nettoyé). */
  userMessage: string;
  /** Images jointes au message (data URL), pour les modèles vision. */
  images?: string[];
  /** Contenu texte des fichiers joints, injecté après le message. */
  fileContext?: string;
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
  /** Captures d'écran prises pendant ce tour par l'outil screen_capture. */
  captures?: ScreenCapture[];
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
  captures?: ScreenCapture[];
  /** Compteur d'appels identiques (anti-boucle / anti-hallucination). */
  toolCallCounts?: Record<string, number>;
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

  const captureContext =
    connection && desktopSupportsScreenCapture(connection.studioVersion)
      ? "Capture d'écran : disponible via Luna Desktop (outil screen_capture, l'image capturée t'est transmise dans le résultat de l'outil)."
      : "Capture d'écran : NON disponible (Luna Desktop 0.4.6+ connecté requis ; l'outil screen_capture échouera).";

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
        content: `${input.userMessage}${input.fileContext ?? ""}\n\n[Contexte serveur] ${studioContext} ${blenderContext} ${captureContext} ${dateContext}${questionHint ? ` ${questionHint}` : ""}${planHint ? ` ${planHint}` : ""}`,
        ...(input.images && input.images.length > 0
          ? { images: input.images }
          : {}),
      },
    ],
    activity: [],
    questionnaires: [],
    captures: [],
    toolCallCounts: {},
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
    const toolName = parsed.outil.trim().toLowerCase().slice(0, 80);
    const toolArgs = safeToolArgs(parsed.args);
    state.captures ??= [];
    state.toolCallCounts ??= {};
    const signature = toolSignature(toolName, toolArgs);
    const callCount = state.toolCallCounts[signature] ?? 0;
    state.toolCallCounts[signature] = callCount + 1;
    // Anti-boucle : un même appel d'outil avec les mêmes arguments ne doit pas
    // être rejoué indéfiniment par le modèle (hallucination / blocage).
    if (callCount >= 2) {
      state.messages.push({
        role: "assistant",
        content: content.slice(0, 4000),
      });
      state.messages.push({
        role: "user",
        content:
          callCount >= 3
            ? `[SYSTÈME] Tu répètes l'outil « ${toolName} » avec les mêmes arguments sans progresser. Arrête immédiatement et explique à l'utilisateur le résultat réel ou le blocage, en markdown, sans JSON.`
            : `[SYSTÈME] L'outil « ${toolName} » a déjà été exécuté deux fois avec exactement ces arguments. Utilise le résultat déjà obtenu ou change d'outil/arguments ; ne répète pas cet appel.`,
      });
      if (state.iterations >= MAX_ITERATIONS || callCount >= 3) {
        state.reply =
          "Je m'arrête ici : mes derniers appels d'outils se répétaient sans progresser. Reformule ta demande ou précise ce que tu attends.";
        state.done = true;
      }
      return { done: state.done, reply: state.reply, newActivity };
    }
    const { outcome, activity: act } = await executeMissionTool(
      toolName,
      toolArgs,
      ctx,
    );
    state.activity.push(act);
    newActivity.push(act);
    callbacks.onActivity?.(act);
    if (
      toolName === "poser_questions" &&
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
    const capture = outcome.ok ? captureFromToolData(outcome.data) : null;
    if (capture) state.captures.push(capture);
    const sanitizedData = capture
      ? sanitizeToolResult(outcome.data)
      : (outcome.data ?? { succes: outcome.ok });
    state.messages.push({
      role: "assistant",
      content: content.slice(0, 4000),
    });
    state.messages.push({
      role: "user",
      content: `[Résultat outil ${toolName}] ${JSON.stringify(sanitizedData).slice(0, toolName === "studio_lire_script" ? 40_000 : MAX_TOOL_RESULT_CHARS)}`,
      ...(capture ? { images: [capture.dataUrl] } : {}),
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
    captures: state.captures ?? [],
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

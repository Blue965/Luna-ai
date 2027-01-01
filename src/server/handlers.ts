/**
 * Logique des routes /api — chargée uniquement côté serveur (import dynamique
 * depuis src/routes/api/*). Reprend fidèlement les routes de l'ancien site.
 */
import { z } from "zod";
import { clerkClient } from "@clerk/tanstack-react-start/server";
import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";
import { jsonError, readJsonBody, requireUser, sanitizeUserContent } from "@/server/api-utils";
import { loadUser, type LunaUser } from "@/server/auth";
import { isRobloxOAuthConfigured } from "@/server/roblox-oauth";
import {
  creationSchema, debugSchema, gameplaySchema, generateSchema, learningActionSchema, missionLocalCancelSchema, missionLocalStartSchema, missionLocalStepSchema,
  missionPlanActionSchema, missionSchema,
  preferencesSchema, profileUpdateSchema, providerSaveSchema, providerDeleteSchema,
  studioConnectionActionSchema, firstIssueMessage,
} from "@/lib/validation";
import { parseByokModelId } from "@/lib/ai-providers";
import { parseChatGptModelId } from "@/lib/chatgpt-models";
import {
  listUserProviders,
  removeUserProvider,
  saveUserProvider,
  UserProviderError,
} from "@/server/user-providers";
import { cleanLessonText, EMPTY_LUNA_LEARNING, normalizeLearning } from "@/server/luna-learning";
import { LUNA_MAX_LESSONS } from "@/lib/types";
import { AI_RATE_LIMIT, rateLimit } from "@/server/rate-limit";
import { getSystemPrompt } from "@/server/prompts";
import { AiGatewayError, callLuna, extractJsonObject, generateCreationImage, type AiMessage } from "@/server/provider";
import {
  advanceMissionTurn,
  appendNewPlanMarkers,
  prepareMissionTurn,
  runMissionTurn,
  type MissionTurnState,
} from "@/server/mission-agent";
import type { ThinkingMode } from "@/lib/mission-options";
import { modelAvailability } from "@/server/model-routes";
import { displayUserContent, encodeAnswersMarker, encodeQuestionnaireMarker, extractAnswerPayloads, parseAnswers } from "@/lib/mission-questions";
import {
  buildAttachmentContext,
  encodeAttachmentsMarker,
  summarizeAttachments,
  type MissionAttachment,
} from "@/lib/mission-attachments";
import { cleanHistory, conversationPlans } from "@/server/mission-serialize";
import type { MissionStreamEvent } from "@/lib/mission-stream";
import { listMissionActivities } from "@/server/mission-activities";
import { appendNewGameMarkers, conversationGameExports } from "@/server/game-exports";
import {
  completeCommand, createConnection, deactivateConnections, getActiveConnection, enqueueCommand, getRecentLogs,
  getConnectionByPairingCode, heartbeat, isAlive, pendingCommands, pruneOldLogs, pushLogs,
} from "@/server/studio-bridge";
import { mergePreferences, parsePreferences } from "@/server/preferences";
import {
  consumeCredits,
  creditsPayload,
  getCredits,
  quotaResponse,
  refundCredits,
  withCreditHeaders,
} from "@/server/credits";
import type {
  AppPublicConfig, AssistantType, ConversationDetail, ConversationSummary, CreationResult, DiagnosisResult,
  GameplayReply, GenerationResult, MissionChatResponse, MissionHistory, ScriptLevel, UserPreferences,
  StudioConnectionStatus, UserProfile, UserStats,
} from "@/lib/types";

/** Prépare le marqueur persisté et le contexte modèle des pièces jointes. */
function prepareMissionAttachments(attachments: MissionAttachment[] | undefined) {
  const list = attachments ?? [];
  if (list.length === 0) {
    return { marker: "", fileContext: "", images: [] as string[] };
  }
  const { fileText, images } = buildAttachmentContext(list);
  return {
    marker: encodeAttachmentsMarker(summarizeAttachments(list)),
    fileContext: fileText,
    images,
  };
}

const ASSISTANTS: AssistantType[] = ["mission", "atelier", "clinique", "gameplay"];
const asAssistant = (v: string): AssistantType => (ASSISTANTS.includes(v as AssistantType) ? (v as AssistantType) : "atelier");
const now = () => new Date().toISOString();

function aiErrorMessage(error: unknown): string {
  if (error instanceof AiGatewayError) return error.message;
  console.error("[Luna AI]", error);
  return "Erreur inattendue du serveur.";
}

function aiError(error: unknown): Response {
  const message = aiErrorMessage(error);
  if (error instanceof AiGatewayError) return Response.json({ error: message, code: "AI_ERROR" }, { status: error.status === 429 || error.status === 402 || error.status === 503 ? error.status : 502 });
  return Response.json({ error: message, code: "SERVER_ERROR" }, { status: 500 });
}

/** Réponse SSE pour le chat en direct (un événement JSON par ligne `data:`). */
function sseResponse(run: (send: (event: MissionStreamEvent) => void) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (event: MissionStreamEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
      };
      try {
        await run(send);
      } catch (error) {
        send({ type: "error", error: aiErrorMessage(error) });
      } finally {
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            /* Flux déjà fermé par le client. */
          }
        }
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

const wantsMissionStream = (request: Request) =>
  (request.headers.get("accept") ?? "").includes("text/event-stream");

function limited(key: string, what: string): Response | null {
  const limit = rateLimit(key, AI_RATE_LIMIT.limit, AI_RATE_LIMIT.windowMs);
  if (limit.ok) return null;
  return Response.json({
    error: `Limite d'utilisation atteinte (${AI_RATE_LIMIT.limit} ${what} / 5 min). Réessaie dans ${Math.ceil(limit.retryAfterSeconds / 60)} minute(s).`,
    code: "RATE_LIMITED",
  }, { status: 429 });
}

async function createConversation(userId: string, assistantType: AssistantType, title: string, meta: unknown, messages: Array<{ role: string; content: string }>) {
  const { data, error } = await supabaseAdmin.from("conversations")
    .insert({ user_id: userId, assistant_type: assistantType, title, meta: meta as never }).select("id").single();
  if (error || !data) throw new Error(error?.message ?? "conversation");
  if (messages.length) await addMessages(data.id, messages);
  return data.id as string;
}

async function addMessages(conversationId: string, messages: Array<{ role: string; content: string }>) {
  // Insertion une par une : l'ordre chronologique est garanti.
  for (const m of messages) await supabaseAdmin.from("messages").insert({ conversation_id: conversationId, role: m.role, content: m.content });
  await supabaseAdmin.from("conversations").update({ updated_at: now() }).eq("id", conversationId);
}

async function ownedConversation(id: string, userId: string) {
  const { data } = await supabaseAdmin.from("conversations").select("*").eq("id", id).maybeSingle();
  return data && data.user_id === userId ? data : null;
}

async function lastMessages(conversationId: string, take: number) {
  const { data } = await supabaseAdmin.from("messages").select("role,content,created_at")
    .eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(take);
  return data ?? [];
}

const strArr = (v: unknown, max: number) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, max) : []);
const asStr = (v: unknown, fb: string) => (typeof v === "string" && v.trim() ? v : fb);

/* ------------------------------ Config ------------------------------ */
export async function config(): Promise<Response> {
  const cfg: AppPublicConfig = {
    unconfiguredModelPrefixes: Object.entries({
      openai: process.env.LOVABLE_API_KEY, google: process.env.LOVABLE_API_KEY,
      groq: process.env.GROQ_API_KEY, cohere: process.env.COHERE_API_KEY,
      requesty: process.env.REQUESTY_API_KEY, orcarouter: process.env.ORCAROUTER_API_KEY,
      openrouter: process.env.OPENROUTER_API_KEY, xkiro: process.env.XKIRO_API_KEY,
    }).filter(([, key]) => !key?.trim()).map(([prefix]) => prefix),
    robloxOAuthConfigured: isRobloxOAuthConfigured(),
    modelAvailability: modelAvailability(),
    aiProvider: "lovable",
    version: "1.2.0",
  };
  return Response.json(cfg, { headers: { "Cache-Control": "no-store" } });
}

/* ------------------------------ Atelier ----------------------------- */
const LEVEL_LABEL: Record<ScriptLevel, string> = { debutant: "Débutant", intermediaire: "Intermédiaire", avance: "Avancé" };

export async function generate(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const parsed = await readJsonBody(request, generateSchema);
  if ("response" in parsed) return parsed.response;
  const input = parsed.data;
  const rl = limited(`atelier:${user.id}`, "générations"); if (rl) return rl;
  const debit = await consumeCredits(user.id, "generation", user.preferences);
  if (!debit.ok) return quotaResponse(debit);
  const description = sanitizeUserContent(input.description);
  const userContent = `<demande_utilisateur>\nDescription : ${description}\nType de script : ${input.scriptType}\nNiveau : ${LEVEL_LABEL[input.level]}\nPriorité : ${input.focus}\n</demande_utilisateur>\n\nRéponds uniquement avec l'objet JSON demandé dans tes instructions.`;
  const prefs = parsePreferences(JSON.stringify(user.preferences ?? {}));
  let ai;
  try {
    ai = await callLuna(getSystemPrompt("atelier", userContent, prefs.lunaLearning), [{ role: "user", content: userContent }], prefs.builtinModel, "standard", undefined, { userId: user.id });
  } catch (e) { await refundCredits(user.id, "generation"); return aiError(e); }
  const json = extractJsonObject<Record<string, unknown>>(ai.content);
  const script = typeof json?.script === "string" && json.script.trim() ? json.script : null;
  if (!script) { await refundCredits(user.id, "generation"); return jsonError(502, "La réponse du modèle est incomplète. Réessaie.", "AI_PARSE_ERROR"); }
  const result: GenerationResult = {
    conversationId: "", script,
    explication: asStr(json?.explication, "Explication indisponible."),
    emplacement: asStr(json?.emplacement, "Emplacement à déterminer selon ton projet."),
    remarques: strArr(json?.remarques, 6), provider: ai.provider, demo: ai.demo, model: ai.model,
  };
  const id = await createConversation(user.id, "atelier", description.slice(0, 60) + (description.length > 60 ? "…" : ""),
    { scriptType: input.scriptType, level: input.level, focus: input.focus, provider: ai.provider, demo: ai.demo },
    [
      { role: "user", content: `[${input.scriptType} · ${LEVEL_LABEL[input.level]} · ${input.focus}]\n${description}` },
      { role: "assistant", content: JSON.stringify({ script: result.script, explication: result.explication, emplacement: result.emplacement, remarques: result.remarques }) },
    ]);
  return withCreditHeaders(Response.json({ ...result, conversationId: id }), debit.credits);
}

/* ------------------------------ Clinique ---------------------------- */
export async function debug(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const parsed = await readJsonBody(request, debugSchema);
  if ("response" in parsed) return parsed.response;
  const input = parsed.data;
  const rl = limited(`clinique:${user.id}`, "analyses"); if (rl) return rl;
  const debit = await consumeCredits(user.id, "diagnosis", user.preferences);
  if (!debit.ok) return quotaResponse(debit);
  const code = sanitizeUserContent(input.code);
  const errorMessage = sanitizeUserContent(input.errorMessage);
  const context = input.context ? sanitizeUserContent(input.context) : "";
  const userContent = `<cas_a_analyser>\nMessage d'erreur (Output Roblox Studio) :\n${errorMessage}\n\nCode source :\n\`\`\`lua\n${code}\n\`\`\`\n${context ? `\nContexte supplémentaire : ${context}\n` : ""}</cas_a_analyser>\n\nRéponds uniquement avec l'objet JSON demandé dans tes instructions.`;
  const prefs = parsePreferences(JSON.stringify(user.preferences ?? {}));
  let ai;
  try {
    ai = await callLuna(getSystemPrompt("clinique", userContent, prefs.lunaLearning), [{ role: "user", content: userContent }], prefs.builtinModel, "standard", undefined, { userId: user.id });
  } catch (e) { await refundCredits(user.id, "diagnosis"); return aiError(e); }
  const json = extractJsonObject<Record<string, unknown>>(ai.content);
  const codeCorrige = typeof json?.codeCorrige === "string" && json.codeCorrige.trim() ? json.codeCorrige : null;
  if (!codeCorrige) { await refundCredits(user.id, "diagnosis"); return jsonError(502, "La réponse du modèle est incomplète. Réessaie.", "AI_PARSE_ERROR"); }
  const result: DiagnosisResult = {
    conversationId: "", diagnostic: asStr(json?.diagnostic, "Diagnostic indisponible."),
    causeProbable: asStr(json?.causeProbable, "Cause non identifiée."), codeCorrige,
    explication: asStr(json?.explication, ""), emplacement: asStr(json?.emplacement, "Conserve l'emplacement actuel du script."),
    conseils: strArr(json?.conseils, 8), provider: ai.provider, demo: ai.demo, model: ai.model,
  };
  const id = await createConversation(user.id, "clinique", `Bug : ${errorMessage.slice(0, 52)}${errorMessage.length > 52 ? "…" : ""}`,
    { provider: ai.provider, demo: ai.demo },
    [
      { role: "user", content: `Erreur : ${errorMessage}\n${context ? `Contexte : ${context}\n` : ""}\n\`\`\`lua\n${code}\n\`\`\`` },
      { role: "assistant", content: JSON.stringify({ diagnostic: result.diagnostic, causeProbable: result.causeProbable, codeCorrige: result.codeCorrige, explication: result.explication, emplacement: result.emplacement, conseils: result.conseils }) },
    ]);
  return withCreditHeaders(Response.json({ ...result, conversationId: id }), debit.credits);
}

/* ------------------------------ Gameplay ---------------------------- */
export async function gameplay(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const parsed = await readJsonBody(request, gameplaySchema);
  if ("response" in parsed) return parsed.response;
  const input = parsed.data;
  const rl = limited(`gameplay:${user.id}`, "messages"); if (rl) return rl;
  const message = sanitizeUserContent(input.message);
  let conversationId = "";
  let history: AiMessage[] = [];
  if (input.conversationId) {
    const conv = await ownedConversation(input.conversationId, user.id);
    if (!conv) return jsonError(404, "Conversation introuvable.", "NOT_FOUND");
    conversationId = conv.id;
    history = (await lastMessages(conv.id, 12)).reverse().map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.content }));
  }
  const debit = await consumeCredits(user.id, "gameplay", user.preferences);
  if (!debit.ok) return quotaResponse(debit);
  const prefs = parsePreferences(JSON.stringify(user.preferences ?? {}));
  let ai;
  try {
    ai = await callLuna(getSystemPrompt("gameplay", message, prefs.lunaLearning), [...history, { role: "user", content: message }], prefs.builtinModel, "standard", undefined, { userId: user.id });
  } catch (e) { await refundCredits(user.id, "gameplay"); return aiError(e); }
  const pair = [{ role: "user", content: message }, { role: "assistant", content: ai.content }];
  if (!conversationId) {
    conversationId = await createConversation(user.id, "gameplay", message.slice(0, 60) + (message.length > 60 ? "…" : ""), { provider: ai.provider, demo: ai.demo }, pair);
  } else {
    await addMessages(conversationId, pair);
  }
  const reply: GameplayReply = { conversationId, reply: ai.content, provider: ai.provider, demo: ai.demo, model: ai.model };
  return withCreditHeaders(Response.json(reply), debit.credits);
}

/* ------------------------------ Créations visuelles ----------------- */
export async function creation(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const parsed = await readJsonBody(request, creationSchema);
  if ("response" in parsed) return parsed.response;
  const input = parsed.data;
  const rl = limited(`creations:${user.id}`, "créations visuelles"); if (rl) return rl;
  const debit = await consumeCredits(user.id, "creation", user.preferences);
  if (!debit.ok) return quotaResponse(debit);
  const prompt = sanitizeUserContent(input.prompt);
  let generated: { image: string; fullPrompt: string };
  try {
    generated = await generateCreationImage(prompt, input.kind, input.style);
  } catch (e) { await refundCredits(user.id, "creation"); return aiError(e); }
  const result: CreationResult = {
    id: crypto.randomUUID(),
    kind: input.kind,
    prompt,
    fullPrompt: generated.fullPrompt,
    image: generated.image,
    createdAt: now(),
  };
  return withCreditHeaders(
    Response.json(result, { headers: { "Cache-Control": "private, no-store" } }),
    debit.credits,
  );
}

/* ------------------------------ Crédits ----------------------------- */

export async function creditsGet(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const status = await getCredits(auth.user.id, auth.user.preferences);
  return Response.json(creditsPayload(status), {
    headers: { "Cache-Control": "private, no-store" },
  });
}

/* ------------------------------ Mission ----------------------------- */
export async function missionGet(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const requestedId = new URL(request.url).searchParams.get("conversationId") ?? "";
  let conv;
  if (requestedId) conv = await ownedConversation(requestedId, auth.user.id);
  else {
    const { data } = await supabaseAdmin.from("conversations").select("*").eq("user_id", auth.user.id).eq("assistant_type", "mission")
      .order("updated_at", { ascending: false }).limit(1).maybeSingle();
    conv = data;
  }
  if (!conv) {
    const empty: MissionHistory = { conversationId: null, title: null, messages: [], plans: [], games: [] };
    return Response.json(empty);
  }
  const { data: msgs } = await supabaseAdmin.from("messages").select("*").eq("conversation_id", conv.id).order("created_at", { ascending: true }).limit(80);
  const history: MissionHistory = {
    conversationId: conv.id, title: conv.title,
    messages: (msgs ?? []).map((m) => ({ id: m.id, role: m.role === "assistant" ? "assistant" : "user", content: m.content, createdAt: m.created_at })),
    plans: await conversationPlans(conv.id),
    games: await conversationGameExports(conv.id),
  };
  return Response.json(history);
}

async function completeTurn(conversationId: string, turnStart: Date, turn: Awaited<ReturnType<typeof runMissionTurn>>, closeRunning: boolean): Promise<MissionChatResponse> {
  let reply = turn.reply;
  for (const questionnaire of turn.questionnaires) {
    reply += `\n\n${encodeQuestionnaireMarker(questionnaire)}`;
  }
  reply = await appendNewPlanMarkers(conversationId, reply, turnStart);
  reply = await appendNewGameMarkers(conversationId, reply, turnStart);
  await addMessages(conversationId, [{ role: "assistant", content: reply }]);
  if (closeRunning) {
    const { data: running } = await supabaseAdmin.from("action_plans").select("*").eq("conversation_id", conversationId).eq("status", "accepted")
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (running) {
      const steps = Array.isArray(running.steps) ? (running.steps as Array<{ status?: string }>) : [];
      if (steps.length > 0) {
        const allHandled = steps.every((s) => s.status === "terminee" || s.status === "echouee");
        if (allHandled) await supabaseAdmin.from("action_plans").update({ status: "completed", updated_at: now() }).eq("id", running.id);
        else await supabaseAdmin.from("action_plans").update({
          status: "cancelled", updated_at: now(),
          steps: steps.map((s) => (s.status === "en_cours" ? { ...s, status: "en_attente", note: "Interrompue — relance en acceptant un nouveau plan." } : s)),
        }).eq("id", running.id);
      }
    }
  }
  const plans = await conversationPlans(conversationId);
  const pending = plans.filter((p) => p.status === "proposed").at(-1) ?? null;
  const response: MissionChatResponse = {
    conversationId,
    reply,
    plans,
    activity: turn.activity,
    games: await conversationGameExports(conversationId),
    ...(turn.captures && turn.captures.length > 0 ? { captures: turn.captures } : {}),
    pendingPlanId: pending?.id ?? null,
    provider: turn.provider,
    demo: turn.demo,
    model: turn.model,
  };
  return response;
}

async function finishTurn(conversationId: string, turnStart: Date, turn: Awaited<ReturnType<typeof runMissionTurn>>, closeRunning: boolean): Promise<Response> {
  return Response.json(await completeTurn(conversationId, turnStart, turn, closeRunning));
}

export async function missionPost(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const parsed = await readJsonBody(request, missionSchema);
  if ("response" in parsed) return parsed.response;
  const input = parsed.data;
  const rl = limited(`mission:${user.id}`, "messages"); if (rl) return rl;
  const rawMessage = sanitizeUserContent(input.message);
  const attachments = prepareMissionAttachments(input.attachments);
  const answers = input.answers ? parseAnswers(input.answers) : null;
  const message = `${attachments.marker}${answers ? `${encodeAnswersMarker(answers)}\n${rawMessage}` : rawMessage}`;
  const answeredQuestions = answers != null || extractAnswerPayloads(rawMessage).length > 0;
  const userMessage = displayUserContent(message) || displayUserContent(rawMessage) || rawMessage;
  const questionMode = input.questionMode === true && !answeredQuestions;
  let conversationId: string | null = null;
  let history: AiMessage[] = [];
  if (input.conversationId) {
    const conv = await ownedConversation(input.conversationId, user.id);
    if (!conv) return jsonError(404, "Conversation introuvable.", "NOT_FOUND");
    conversationId = conv.id;
    history = cleanHistory(await lastMessages(conv.id, 14));
  }
  const debit = await consumeCredits(user.id, "mission", user.preferences);
  if (!debit.ok) return quotaResponse(debit);
  if (!conversationId) {
    conversationId = await createConversation(user.id, "mission", userMessage.slice(0, 60) + (userMessage.length > 60 ? "…" : ""), null, []);
  }
  await addMessages(conversationId, [{ role: "user", content: message }]);
  const turnStart = new Date();
  const prefs = parsePreferences(JSON.stringify(user.preferences ?? {}));
  const builtinModel = prefs.builtinModel;
  if (!wantsMissionStream(request)) {
    let turn;
    try {
      turn = await runMissionTurn({ userId: user.id, conversationId, history, userMessage, fileContext: attachments.fileContext, images: attachments.images, thinkingMode: input.thinkingMode, questionMode, builtinModel, learning: prefs.lunaLearning });
    } catch (e) { await refundCredits(user.id, "mission"); return aiError(e); }
    try {
      const response = await finishTurn(conversationId, turnStart, turn, false);
      return withCreditHeaders(response, debit.credits);
    } catch (e) { await refundCredits(user.id, "mission"); return aiError(e); }
  }
  const stream = sseResponse(async (send) => {
    send({ type: "conversation", conversationId: conversationId as string });
    let turn;
    try {
      turn = await runMissionTurn(
        { userId: user.id, conversationId: conversationId as string, history, userMessage, fileContext: attachments.fileContext, images: attachments.images, thinkingMode: input.thinkingMode, questionMode, builtinModel, learning: prefs.lunaLearning },
        {
          onDelta: (text) => send({ type: "delta", text }),
          onActivity: (activity) => send({ type: "activity", activity }),
        }
      );
    } catch (e) {
      await refundCredits(user.id, "mission");
      send({ type: "error", error: aiErrorMessage(e) });
      return;
    }
    try {
      const data = await completeTurn(conversationId as string, turnStart, turn, false);
      send({ type: "done", data });
    } catch (e) {
      await refundCredits(user.id, "mission");
      send({ type: "error", error: aiErrorMessage(e) });
    }
  });
  return withCreditHeaders(stream, debit.credits);
}

export async function missionPlan(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const parsed = await readJsonBody(request, missionPlanActionSchema);
  if ("response" in parsed) return parsed.response;
  const { conversationId, planId, action, feedback, thinkingMode } = parsed.data;
  const rl = limited(`mission:${user.id}`, "messages"); if (rl) return rl;
  const { data: plan } = await supabaseAdmin.from("action_plans").select("*").eq("id", planId).maybeSingle();
  if (!plan || plan.user_id !== user.id || plan.conversation_id !== conversationId) return jsonError(404, "Plan introuvable.", "NOT_FOUND");
  if (plan.status !== "proposed") return jsonError(409, "Ce plan a déjà été traité.", "PLAN_ALREADY_HANDLED");
  const accepted = action === "accept";
  const cleanFeedback = feedback ? sanitizeUserContent(feedback) : "";
  const debit = await consumeCredits(user.id, "mission_plan", user.preferences);
  if (!debit.ok) return quotaResponse(debit);
  const userMessage = accepted ? `[Système] Plan accepté : ${plan.title}` : `[Système] Plan refusé : ${plan.title}${cleanFeedback ? ` — commentaire : ${cleanFeedback}` : ""}`;
  await supabaseAdmin.from("action_plans").update({ status: accepted ? "accepted" : "refused", updated_at: now() }).eq("id", plan.id);
  const history = cleanHistory(await lastMessages(conversationId, 12));
  await addMessages(conversationId, [{ role: "user", content: userMessage }]);
  const modelMessage = accepted
    ? `[Système] L'utilisateur a ACCEPTÉ le plan « ${plan.title} ». Exécute-le MAINTENANT, sans reproposer un plan : pour chaque étape, appelle maj_etape avec statut "en_cours", réalise le travail, puis maj_etape avec "terminee" ou "echouee". Insère les scripts en un lot ou, pour un fichier de jeu, appelle creer_fichier_jeu. Termine par terminer_plan et un bilan court des résultats réels. Si un export .rbxlx a été créé, ne régénère pas son code dans la réponse : le téléchargement contient déjà les scripts complets.`
    : `[Système] L'utilisateur a REFUSÉ le plan « ${plan.title} ».${cleanFeedback ? ` Son commentaire : « ${cleanFeedback} ».` : ""} Propose un plan corrigé avec propose_plan (ou demande les précisions manquantes), puis réponds brièvement.`;
  const turnStart = new Date();
  const prefs = parsePreferences(JSON.stringify(user.preferences ?? {}));
  const builtinModel = prefs.builtinModel;
  if (!wantsMissionStream(request)) {
    let turn;
    try {
      turn = await runMissionTurn({ userId: user.id, conversationId, history, userMessage: modelMessage, thinkingMode, acceptedPlan: accepted, builtinModel, learning: prefs.lunaLearning });
    } catch (e) {
      // L'exécution a échoué : le plan ne doit pas rester bloqué « en cours ».
      if (accepted) await supabaseAdmin.from("action_plans").update({ status: "cancelled", updated_at: now() }).eq("id", plan.id).eq("status", "accepted");
      await refundCredits(user.id, "mission_plan");
      return aiError(e);
    }
    try {
      const response = await finishTurn(conversationId, turnStart, turn, true);
      return withCreditHeaders(response, debit.credits);
    } catch (e) {
      await refundCredits(user.id, "mission_plan");
      return aiError(e);
    }
  }
  const stream = sseResponse(async (send) => {
    send({ type: "conversation", conversationId });
    let turn;
    try {
      turn = await runMissionTurn(
        { userId: user.id, conversationId, history, userMessage: modelMessage, thinkingMode, acceptedPlan: accepted, builtinModel, learning: prefs.lunaLearning },
        {
          onDelta: (text) => send({ type: "delta", text }),
          onActivity: (activity) => send({ type: "activity", activity }),
        }
      );
    } catch (e) {
      if (accepted) await supabaseAdmin.from("action_plans").update({ status: "cancelled", updated_at: now() }).eq("id", plan.id).eq("status", "accepted");
      await refundCredits(user.id, "mission_plan");
      send({ type: "error", error: aiErrorMessage(e) });
      return;
    }
    try {
      const data = await completeTurn(conversationId, turnStart, turn, true);
      send({ type: "done", data });
    } catch (e) {
      await refundCredits(user.id, "mission_plan");
      send({ type: "error", error: aiErrorMessage(e) });
    }
  });
  return withCreditHeaders(stream, debit.credits);
}

/* ---------------- Chat Luna local (ChatGPT abonnement, desktop) --------- */

interface PendingLocalTurn {
  turnId: string;
  createdAt: number;
  turnStart: string;
  state: MissionTurnState;
  modelId: string;
  slug: string;
  requestedLabel: string;
  thinkingMode: ThinkingMode;
  acceptedPlan?: boolean;
  planId?: string;
}

const PENDING_LOCAL_META_KEY = "pendingLocalTurn";
const PENDING_LOCAL_TTL_MS = 30 * 60 * 1000;

function conversationMeta(conv: { meta?: unknown }): Record<string, unknown> {
  const meta = conv.meta;
  if (meta && typeof meta === "object" && !Array.isArray(meta)) {
    return { ...(meta as Record<string, unknown>) };
  }
  return {};
}

async function writePendingLocalTurn(
  conversationId: string,
  meta: Record<string, unknown>,
  pending: PendingLocalTurn | null,
): Promise<void> {
  const next: Record<string, unknown> = { ...meta };
  if (pending) next[PENDING_LOCAL_META_KEY] = pending;
  else delete next[PENDING_LOCAL_META_KEY];
  const { error } = await supabaseAdmin
    .from("conversations")
    .update({ meta: next as never })
    .eq("id", conversationId);
  if (error) throw new Error(error.message ?? "conversations.meta");
}

function readPendingLocalTurn(meta: Record<string, unknown>): PendingLocalTurn | null {
  const raw = meta[PENDING_LOCAL_META_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const pending = raw as Partial<PendingLocalTurn>;
  if (
    typeof pending.turnId !== "string" ||
    typeof pending.createdAt !== "number" ||
    typeof pending.turnStart !== "string" ||
    typeof pending.modelId !== "string" ||
    typeof pending.slug !== "string" ||
    typeof pending.requestedLabel !== "string" ||
    (pending.thinkingMode !== "standard" &&
      pending.thinkingMode !== "balanced" &&
      pending.thinkingMode !== "thinking") ||
    !pending.state ||
    typeof pending.state !== "object"
  ) {
    return null;
  }
  return pending as PendingLocalTurn;
}

function localModelRequest(
  state: MissionTurnState,
  thinkingMode: ThinkingMode,
) {
  return {
    system: state.systemPrompt,
    messages: state.messages,
    thinkingMode,
  };
}

function localTurnResponse(
  conversationId: string,
  pending: PendingLocalTurn,
  state: MissionTurnState,
) {
  return {
    conversationId,
    turnId: pending.turnId,
    model: {
      id: pending.modelId,
      slug: pending.slug,
      label: pending.requestedLabel,
    },
    request: localModelRequest(state, pending.thinkingMode),
  };
}

/**
 * Démarre un tour de chat Luna dont l'inférence sera faite localement par
 * Luna Desktop avec l'abonnement ChatGPT (jetons jamais envoyés au serveur).
 */
export async function missionLocalStart(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const parsed = await readJsonBody(request, missionLocalStartSchema);
  if ("response" in parsed) return parsed.response;
  const input = parsed.data;
  const rl = limited(`mission:${user.id}`, "messages");
  if (rl) return rl;
  const prefs = parsePreferences(JSON.stringify(user.preferences ?? {}));
  const modelId = prefs.builtinModel;
  const chatgpt = modelId ? parseChatGptModelId(modelId) : null;
  if (!modelId || !chatgpt) {
    return jsonError(
      400,
      "Choisis un modèle de ton abonnement ChatGPT dans la palette avant d'utiliser le chat local.",
      "CHATGPT_MODEL_REQUIRED",
    );
  }
  const requestedLabel = `ChatGPT · ${chatgpt.slug}`;
  const turnId = crypto.randomUUID();
  let conversationId: string | null = null;
  const creditAction = input.kind === "message" ? "mission" : "mission_plan";
  let chargedCredits: Awaited<ReturnType<typeof getCredits>> | undefined;
  let planId: string | undefined;
  let acceptedPlan: boolean | undefined;

  try {
    let history: AiMessage[] = [];
    let planTurnInput: { modelMessage: string; acceptedPlan: boolean } | null = null;
    let userMessageForTurn = "";
    let questionModeForTurn = false;
    let fileContextForTurn: string | undefined;
    let imagesForTurn: string[] | undefined;

    if (input.kind === "message") {
      const rawMessage = sanitizeUserContent(input.message);
      const attachments = prepareMissionAttachments(input.attachments);
      const answers = input.answers ? parseAnswers(input.answers) : null;
      const message = `${attachments.marker}${answers ? `${encodeAnswersMarker(answers)}\n${rawMessage}` : rawMessage}`;
      fileContextForTurn = attachments.fileContext;
      imagesForTurn = attachments.images;
      const answeredQuestions =
        answers != null || extractAnswerPayloads(rawMessage).length > 0;
      const userMessage =
        displayUserContent(message) || displayUserContent(rawMessage) || rawMessage;
      const questionMode = input.questionMode === true && !answeredQuestions;
      if (input.conversationId) {
        const conv = await ownedConversation(input.conversationId, user.id);
        if (!conv) return jsonError(404, "Conversation introuvable.", "NOT_FOUND");
        conversationId = conv.id;
        history = cleanHistory(await lastMessages(conv.id, 14));
      }
      const debit = await consumeCredits(user.id, "mission", user.preferences);
      if (!debit.ok) return quotaResponse(debit);
      chargedCredits = debit.credits;
      if (!conversationId) {
        conversationId = await createConversation(
          user.id,
          "mission",
          userMessage.slice(0, 60) + (userMessage.length > 60 ? "…" : ""),
          null,
          [],
        );
      }
      await addMessages(conversationId, [{ role: "user", content: message }]);
      userMessageForTurn = userMessage;
      questionModeForTurn = questionMode;
    } else {
      const conv = await ownedConversation(input.conversationId, user.id);
      if (!conv) return jsonError(404, "Conversation introuvable.", "NOT_FOUND");
      conversationId = conv.id;
      const { data: plan } = await supabaseAdmin
        .from("action_plans")
        .select("*")
        .eq("id", input.planId)
        .maybeSingle();
      if (!plan || plan.user_id !== user.id || plan.conversation_id !== conversationId) {
        return jsonError(404, "Plan introuvable.", "NOT_FOUND");
      }
      if (plan.status !== "proposed") {
        return jsonError(409, "Ce plan a déjà été traité.", "PLAN_ALREADY_HANDLED");
      }
      const accepted = input.action === "accept";
      const cleanFeedback = input.feedback ? sanitizeUserContent(input.feedback) : "";
      const debit = await consumeCredits(user.id, "mission_plan", user.preferences);
      if (!debit.ok) return quotaResponse(debit);
      chargedCredits = debit.credits;
      const userMessage = accepted
        ? `[Système] Plan accepté : ${plan.title}`
        : `[Système] Plan refusé : ${plan.title}${cleanFeedback ? ` — commentaire : ${cleanFeedback}` : ""}`;
      await supabaseAdmin
        .from("action_plans")
        .update({ status: accepted ? "accepted" : "refused", updated_at: now() })
        .eq("id", plan.id);
      planId = plan.id;
      acceptedPlan = accepted;
      history = cleanHistory(await lastMessages(conversationId, 12));
      await addMessages(conversationId, [{ role: "user", content: userMessage }]);
      const modelMessage = accepted
        ? `[Système] L'utilisateur a ACCEPTÉ le plan « ${plan.title} ». Exécute-le MAINTENANT, sans reproposer un plan : pour chaque étape, appelle maj_etape avec statut "en_cours", réalise le travail, puis maj_etape avec "terminee" ou "echouee". Insère les scripts en un lot ou, pour un fichier de jeu, appelle creer_fichier_jeu. Termine par terminer_plan et un bilan court des résultats réels. Si un export .rbxlx a été créé, ne régénère pas son code dans la réponse : le téléchargement contient déjà les scripts complets.`
        : `[Système] L'utilisateur a REFUSÉ le plan « ${plan.title} ».${cleanFeedback ? ` Son commentaire : « ${cleanFeedback} ».` : ""} Propose un plan corrigé avec propose_plan (ou demande les précisions manquantes), puis réponds brièvement.`;
      planTurnInput = { modelMessage, acceptedPlan: accepted };
      userMessageForTurn = modelMessage;
      questionModeForTurn = false;
    }

    if (!conversationId) throw new Error("conversation");
    const turnStart = new Date();
    const state = await prepareMissionTurn({
      userId: user.id,
      conversationId,
      history,
      userMessage: userMessageForTurn,
      fileContext: fileContextForTurn,
      images: imagesForTurn,
      thinkingMode: input.thinkingMode,
      questionMode: questionModeForTurn,
      acceptedPlan: planTurnInput?.acceptedPlan,
      builtinModel: modelId,
      learning: prefs.lunaLearning,
    });

    const pending: PendingLocalTurn = {
      turnId,
      createdAt: Date.now(),
      turnStart: turnStart.toISOString(),
      state,
      modelId,
      slug: chatgpt.slug,
      requestedLabel,
      thinkingMode: input.thinkingMode,
      ...(planId ? { planId } : {}),
      ...(acceptedPlan !== undefined ? { acceptedPlan } : {}),
    };
    const conv = await ownedConversation(conversationId, user.id);
    if (!conv) throw new AiGatewayError(404, "Conversation introuvable.");
    const meta = conversationMeta(conv);
    await writePendingLocalTurn(conversationId, meta, pending);
    return withCreditHeaders(
      Response.json(localTurnResponse(conversationId, pending, state)),
      chargedCredits,
    );
  } catch (error) {
    if (chargedCredits) {
      if (acceptedPlan && planId) {
        await supabaseAdmin
          .from("action_plans")
          .update({ status: "cancelled", updated_at: now() })
          .eq("id", planId)
          .eq("status", "accepted");
      }
      await refundCredits(user.id, creditAction);
    }
    return aiError(error);
  }
}

/**
 * Étape suivante d'un tour local : le client envoie la sortie du modèle
 * (produite localement avec ChatGPT), le serveur exécute l'outil éventuel ou
 * termine le tour, puis renvoie la requête modèle suivante ou la réponse finale.
 */
export async function missionLocalStep(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const parsed = await readJsonBody(request, missionLocalStepSchema);
  if ("response" in parsed) return parsed.response;
  const body = parsed.data;
  const conv = await ownedConversation(body.conversationId, user.id);
  if (!conv) return jsonError(404, "Conversation introuvable.", "NOT_FOUND");
  const meta = conversationMeta(conv);
  const pending = readPendingLocalTurn(meta);
  if (!pending || pending.turnId !== body.turnId) {
    return jsonError(
      409,
      "Ce tour Luna local a expiré ou a déjà été traité. Relance ton message.",
      "LOCAL_TURN_GONE",
    );
  }
  if (Date.now() - pending.createdAt > PENDING_LOCAL_TTL_MS) {
    await writePendingLocalTurn(body.conversationId, meta, null).catch(() => undefined);
    return jsonError(
      409,
      "Ce tour Luna local a expiré. Relance ton message.",
      "LOCAL_TURN_EXPIRED",
    );
  }
  // Consomme immédiatement le tour : un rejeu concurrent ne peut pas exécuter
  // deux fois les outils.
  await writePendingLocalTurn(body.conversationId, meta, null);

  const state = pending.state;
  state.provider = "openai";
  state.demo = false;
  state.model = {
    requestedModel: pending.modelId,
    requestedLabel: pending.requestedLabel,
    mode: "exact",
    provider: "openai",
    providerLabel: "ChatGPT (abonnement)",
    sentModel: pending.slug,
    servedModel: body.servedModel ?? null,
    fallback: false,
  };

  const refundAndFail = async (error: unknown): Promise<Response> => {
    if (pending.planId && pending.acceptedPlan) {
      await supabaseAdmin
        .from("action_plans")
        .update({ status: "cancelled", updated_at: now() })
        .eq("id", pending.planId)
        .eq("status", "accepted");
    }
    await refundCredits(user.id, pending.planId ? "mission_plan" : "mission");
    return aiError(error);
  };

  let step: Awaited<ReturnType<typeof advanceMissionTurn>>;
  try {
    step = await advanceMissionTurn(state, body.content);
  } catch (error) {
    return refundAndFail(error);
  }

  if (!step.done) {
    try {
      const freshConv = await ownedConversation(body.conversationId, user.id);
      const freshMeta = freshConv ? conversationMeta(freshConv) : {};
      pending.state = state;
      await writePendingLocalTurn(body.conversationId, freshMeta, pending);
    } catch (error) {
      return refundAndFail(error);
    }
    return Response.json({
      type: "continue",
      ...localTurnResponse(body.conversationId, pending, state),
      activity: step.newActivity,
    });
  }

  try {
    const turn = {
      reply: step.reply,
      activity: state.activity,
      questionnaires: state.questionnaires,
      captures: state.captures ?? [],
      provider: state.provider,
      demo: state.demo,
      model: state.model,
    };
    const data = await completeTurn(
      body.conversationId,
      new Date(pending.turnStart),
      turn,
      pending.acceptedPlan === true,
    );
    return Response.json({ type: "done", data });
  } catch (error) {
    return refundAndFail(error);
  }
}

/**
 * Abandonne un tour local côté client (inférence ChatGPT impossible, coupure
 * réseau…) : l'état en attente est consommé, le plan éventuel est annulé et
 * les crédits débités au démarrage sont remboursés une seule fois.
 */
export async function missionLocalCancel(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const parsed = await readJsonBody(request, missionLocalCancelSchema);
  if ("response" in parsed) return parsed.response;
  const conv = await ownedConversation(parsed.data.conversationId, user.id);
  if (!conv) return jsonError(404, "Conversation introuvable.", "NOT_FOUND");
  const meta = conversationMeta(conv);
  const pending = readPendingLocalTurn(meta);
  if (!pending || pending.turnId !== parsed.data.turnId) {
    // Tour déjà terminé, déjà remboursé ou jamais créé : abandon idempotent.
    const credits = await getCredits(user.id, user.preferences);
    return withCreditHeaders(
      Response.json({ ok: true, refunded: false }),
      credits,
    );
  }
  await writePendingLocalTurn(parsed.data.conversationId, meta, null);
  if (pending.planId && pending.acceptedPlan) {
    await supabaseAdmin
      .from("action_plans")
      .update({ status: "cancelled", updated_at: now() })
      .eq("id", pending.planId)
      .eq("status", "accepted");
  }
  await refundCredits(
    user.id,
    pending.planId ? "mission_plan" : "mission",
  );
  const credits = await getCredits(user.id, user.preferences);
  return withCreditHeaders(
    Response.json({ ok: true, refunded: true }),
    credits,
  );
}

export async function missionPlans(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const url = new URL(request.url);
  const parsed = z.object({
    conversationId: z.string().uuid().optional(),
    since: z.string().datetime().optional(),
  }).safeParse({
    conversationId: url.searchParams.get("conversationId") || undefined,
    since: url.searchParams.get("since") || undefined,
  });
  if (!parsed.success) return Response.json({ error: firstIssueMessage(parsed.error) }, { status: 400 });
  let conversationId = parsed.data.conversationId;
  if (!conversationId) {
    let query = supabaseAdmin.from("conversations").select("id")
      .eq("user_id", auth.user.id).eq("assistant_type", "mission")
      .order("created_at", { ascending: false }).limit(1);
    if (parsed.data.since) query = query.gte("created_at", parsed.data.since);
    const { data } = await query.maybeSingle();
    conversationId = data?.id;
  }
  if (!conversationId) return Response.json({ conversationId: null, plans: [], activity: [], games: [] });
  if (!(await ownedConversation(conversationId, auth.user.id))) return Response.json({ error: "Conversation introuvable." }, { status: 404 });
  const [plans, activity, games] = await Promise.all([
    conversationPlans(conversationId),
    listMissionActivities(conversationId, auth.user.id, parsed.data.since),
    conversationGameExports(conversationId),
  ]);
  return Response.json({ conversationId, plans, activity, games });
}

export async function gameExportDownload(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const parsed = z.string().uuid().safeParse(new URL(request.url).searchParams.get("exportId") ?? "");
  if (!parsed.success) return jsonError(400, "Fichier de jeu invalide.", "INVALID_EXPORT");
  const { data } = await supabaseAdmin.from("game_exports").select("file_name,content")
    .eq("id", parsed.data).eq("user_id", auth.user.id).maybeSingle();
  if (!data) return jsonError(404, "Fichier de jeu introuvable.", "NOT_FOUND");
  return new Response(data.content, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${data.file_name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

/* ------------------------------ Historique -------------------------- */
async function messageCounts(ids: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (!ids.length) return counts;
  const { data } = await supabaseAdmin.from("messages").select("conversation_id").in("conversation_id", ids);
  for (const r of data ?? []) counts.set(r.conversation_id, (counts.get(r.conversation_id) ?? 0) + 1);
  return counts;
}

function summaries(rows: Array<{ id: string; assistant_type: string; title: string; created_at: string; updated_at: string }>, counts: Map<string, number>): ConversationSummary[] {
  return rows.map((c) => ({ id: c.id, assistantType: asAssistant(c.assistant_type), title: c.title, messageCount: counts.get(c.id) ?? 0, createdAt: c.created_at, updatedAt: c.updated_at }));
}

export async function historyList(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const url = new URL(request.url);
  const assistant = url.searchParams.get("assistant");
  const lp = Number(url.searchParams.get("limit") ?? 50);
  const limit = Number.isFinite(lp) ? Math.min(Math.max(Math.trunc(lp), 1), 100) : 50;
  let q = supabaseAdmin.from("conversations").select("*").eq("user_id", auth.user.id).order("updated_at", { ascending: false }).limit(limit);
  if (assistant && ASSISTANTS.includes(assistant as AssistantType)) q = q.eq("assistant_type", assistant);
  const { data } = await q;
  const rows = data ?? [];
  return Response.json(summaries(rows, await messageCounts(rows.map((r) => r.id))));
}

export async function historyGet(request: Request, id: string): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const conv = await ownedConversation(id, auth.user.id);
  if (!conv) return jsonError(404, "Conversation introuvable.", "NOT_FOUND");
  const { data: msgs } = await supabaseAdmin.from("messages").select("*").eq("conversation_id", id).order("created_at", { ascending: true });
  const messages = (msgs ?? []).map((m) => ({ id: m.id, role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: m.content, createdAt: m.created_at }));
  const detail: ConversationDetail = {
    id: conv.id, assistantType: asAssistant(conv.assistant_type), title: conv.title, messageCount: messages.length,
    createdAt: conv.created_at, updatedAt: conv.updated_at, messages, meta: (conv.meta as Record<string, unknown> | null) ?? null,
  };
  return Response.json(detail);
}

export async function historyDelete(request: Request, id: string): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  if (!(await ownedConversation(id, auth.user.id))) return jsonError(404, "Conversation introuvable.", "NOT_FOUND");
  await supabaseAdmin.from("conversations").delete().eq("id", id);
  return Response.json({ ok: true });
}

export async function stats(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const { data } = await supabaseAdmin.from("conversations").select("id,assistant_type,title,created_at,updated_at").eq("user_id", auth.user.id).order("updated_at", { ascending: false });
  const rows = data ?? [];
  const counts: Record<AssistantType, number> = { mission: 0, atelier: 0, clinique: 0, gameplay: 0 };
  for (const r of rows) if (r.assistant_type in counts) counts[r.assistant_type as AssistantType]++;
  const recent = rows.slice(0, 6);
  const s: UserStats = {
    generations: counts.atelier, bugs: counts.clinique, gameplay: counts.gameplay, missions: counts.mission,
    total: rows.length, recent: summaries(recent, await messageCounts(recent.map((r) => r.id))),
  };
  return Response.json(s);
}

/* ------------------------------ Profil ------------------------------ */
function toProfile(u: LunaUser): UserProfile {
  return {
    id: u.id, username: u.username, displayName: u.displayName, avatarUrl: u.avatarUrl, isDemo: false,
    robloxUserId: u.robloxUserId ?? null,
    email: u.email, authProvider: u.authProvider ?? "email", bio: u.bio, avatarColor: u.avatarColor, createdAt: u.createdAt,
    preferences: parsePreferences(JSON.stringify(u.preferences ?? {})),
  };
}

export async function profileGet(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  return Response.json(toProfile(auth.user));
}

export async function profilePatch(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, profileUpdateSchema);
  if ("response" in parsed) return parsed.response;
  const { pseudo, bio, avatarColor } = parsed.data;
  if (pseudo && pseudo !== auth.user.username) {
    const { data: taken } = await supabaseAdmin.from("profiles").select("id").ilike("username", pseudo).neq("id", auth.user.id).maybeSingle();
    if (taken) return jsonError(409, "Ce pseudo est déjà pris. Choisis-en un autre.", "PSEUDO_TAKEN");
  }
  await supabaseAdmin.from("profiles").update({
    ...(pseudo ? { username: pseudo } : {}), ...(bio !== undefined ? { bio: bio || null } : {}),
    ...(avatarColor ? { avatar_color: avatarColor } : {}), updated_at: now(),
  }).eq("id", auth.user.id);
  const fresh = await loadUser(auth.user.id);
  const withIdentity = fresh
    ? {
        ...fresh,
        email: auth.user.email,
        robloxUserId: auth.user.robloxUserId,
        authProvider: auth.user.authProvider,
      }
    : null;
  return Response.json({ ok: true, profile: withIdentity ? toProfile(withIdentity) : null });
}

export async function preferencesPatch(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, preferencesSchema);
  if ("response" in parsed) return parsed.response;
  // Un modèle personnel ne peut être sélectionné que si son fournisseur est configuré.
  const byok = parsed.data.builtinModel
    ? parseByokModelId(parsed.data.builtinModel)
    : null;
  if (
    byok &&
    !listUserProviders(auth.user.preferences).some(
      (provider) => provider.provider === byok.provider,
    )
  ) {
    return jsonError(
      400,
      "Ajoute d'abord ce fournisseur dans Paramètres → Fournisseurs IA.",
      "PROVIDER_NOT_CONFIGURED",
    );
  }
  // L'apprentissage est géré par /api/user/learning : on le préserve toujours.
  // Les champs réservés (credits, handoff OAuth desktop) sont fusionnés sans perte.
  const current = parsePreferences(JSON.stringify(auth.user.preferences ?? {}));
  const patch: Partial<UserPreferences> = {
    ...parsed.data,
    lunaLearning: current.lunaLearning,
  };
  if (patch.builtinModel === undefined) delete patch.builtinModel;
  const merged = mergePreferences(auth.user.preferences, patch);
  await supabaseAdmin.from("profiles").update({ preferences: merged as never, updated_at: now() }).eq("id", auth.user.id);
  return Response.json({ ok: true, preferences: parsePreferences(merged) });
}

/** Ajoute/retire une consigne apprise ou enregistre un retour utile/inutile. */
export async function learningPost(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, learningActionSchema);
  if ("response" in parsed) return parsed.response;
  const input = parsed.data;
  const current = parsePreferences(JSON.stringify(auth.user.preferences ?? {}));
  const learning = normalizeLearning(current.lunaLearning ?? EMPTY_LUNA_LEARNING);
  let next = learning;
  if (input.action === "teach") {
    const text = cleanLessonText(input.text);
    if (text.length < 3) return jsonError(400, "Consigne trop courte.", "LESSON_TOO_SHORT");
    if (!learning.lessons.some((lesson) => lesson.text.toLowerCase() === text.toLowerCase())) {
      if (learning.lessons.length >= LUNA_MAX_LESSONS) {
        return jsonError(
          409,
          `Luna a déjà ${LUNA_MAX_LESSONS} consignes. Supprime-en une pour en apprendre une nouvelle.`,
          "LESSON_LIMIT",
        );
      }
      next = {
        ...learning,
        lessons: [
          ...learning.lessons,
          { id: crypto.randomUUID(), text, createdAt: now() },
        ],
      };
    }
  } else if (input.action === "remove") {
    next = {
      ...learning,
      lessons: learning.lessons.filter((lesson) => lesson.id !== input.id),
    };
  } else {
    next = {
      ...learning,
      useful: learning.useful + (input.useful ? 1 : 0),
      notUseful: learning.notUseful + (input.useful ? 0 : 1),
    };
  }
  const merged = mergePreferences(auth.user.preferences, { lunaLearning: next });
  const { error } = await supabaseAdmin.from("profiles")
    .update({ preferences: merged as never, updated_at: now() })
    .eq("id", auth.user.id);
  if (error) return jsonError(500, "Impossible d'enregistrer l'apprentissage.", "LEARNING_SAVE_FAILED");
  return Response.json({ ok: true, learning: next });
}

/* ------------------------ Fournisseurs IA (BYOK) -------------------- */

/** Liste les fournisseurs configurés du compte (clés jamais renvoyées). */
export async function providersGet(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  return Response.json(
    { providers: listUserProviders(auth.user.preferences) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Ajoute ou met à jour un fournisseur (clé chiffrée côté serveur). */
export async function providersSave(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, providerSaveSchema);
  if ("response" in parsed) return parsed.response;
  const rl = limited(`providers:${auth.user.id}`, "enregistrements de fournisseur");
  if (rl) return rl;
  try {
    const result = await saveUserProvider(auth.user.preferences, {
      provider: parsed.data.provider,
      model: parsed.data.model,
      apiKey: parsed.data.apiKey || undefined,
    });
    const { error } = await supabaseAdmin.from("profiles")
      .update({ preferences: result.preferences as never, updated_at: now() })
      .eq("id", auth.user.id);
    if (error) {
      return jsonError(500, "Impossible d'enregistrer le fournisseur.", "PROVIDER_SAVE_FAILED");
    }
    return Response.json({
      ok: true,
      provider: result.provider,
      providers: listUserProviders(result.preferences),
      verified: result.verified,
      ...(result.verificationDetail ? { detail: result.verificationDetail } : {}),
    });
  } catch (error) {
    if (error instanceof UserProviderError) {
      return jsonError(error.status, error.message, "PROVIDER_ERROR");
    }
    throw error;
  }
}

/** Supprime un fournisseur ; réinitialise le modèle s'il utilisait sa clé. */
export async function providersDelete(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, providerDeleteSchema);
  if ("response" in parsed) return parsed.response;
  const rl = limited(`providers:${auth.user.id}`, "enregistrements de fournisseur");
  if (rl) return rl;
  const result = removeUserProvider(auth.user.preferences, parsed.data.provider);
  const { error } = await supabaseAdmin.from("profiles")
    .update({ preferences: result.preferences as never, updated_at: now() })
    .eq("id", auth.user.id);
  if (error) {
    return jsonError(500, "Impossible de supprimer le fournisseur.", "PROVIDER_DELETE_FAILED");
  }
  return Response.json({
    ok: true,
    providers: listUserProviders(result.preferences),
    resetModel: result.resetModel,
    preferences: parsePreferences(JSON.stringify(result.preferences)),
  });
}

export async function accountDelete(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const uid = auth.user.id;
  await supabaseAdmin.from("conversations").delete().eq("user_id", uid);
  await supabaseAdmin.from("studio_connections").delete().eq("user_id", uid);
  await supabaseAdmin.from("profiles").delete().eq("id", uid);
  await clerkClient().users.deleteUser(auth.clerkUserId);
  return Response.json({ ok: true });
}

/* ------------------------------ Studio (site) ----------------------- */
async function studioStatus(userId: string): Promise<StudioConnectionStatus> {
  const c = (await getActiveConnection(userId)) ?? (await createConnection(userId));
  return { configured: true, pairingCode: c.pairingCode, connected: isAlive(c), placeName: c.placeName, placeId: c.placeId, lastSeenAt: c.lastSeenAt ? c.lastSeenAt.toISOString() : null };
}

export async function studioConnectionGet(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  if (new URL(request.url).searchParams.get("view") === "logs") {
    const connection = await getActiveConnection(auth.user.id);
    return Response.json(connection ? await getRecentLogs(connection.id, 80) : [], {
      headers: { "Cache-Control": "private, no-store" },
    });
  }
  return Response.json(await studioStatus(auth.user.id));
}

export async function studioConnectionPost(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, studioConnectionActionSchema);
  if ("response" in parsed) return parsed.response;
  const input = parsed.data;
  if (input.action === "hierarchy" || input.action === "script") {
    const connection = await getActiveConnection(auth.user.id);
    if (!connection || !isAlive(connection)) return jsonError(409, "Studio déconnecté.", "OFFLINE");
    if (!rateLimit(`explorer:${auth.user.id}`, 24, 60_000).ok) {
      return jsonError(429, "Trop de lectures. Réessaie dans un instant.", "RATE_LIMITED");
    }
    const command = input.action === "script"
      ? await enqueueCommand(connection.id, "read_script", { chemin: input.chemin })
      : await enqueueCommand(connection.id, "get_hierarchy");
    const result = command.result as Record<string, unknown> | undefined;
    const content = input.action === "hierarchy" ? result?.arbre : result?.code;
    if (!command.ok || result?.succes !== true || typeof content !== "string") {
      return jsonError(502, "Lecture impossible. Vérifie la connexion Studio dans Luna Desktop et le projet ouvert.", "READ_FAILED");
    }
    return Response.json({ content }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (parsed.data.action === "regenerate") await createConnection(auth.user.id);
  else await deactivateConnections(auth.user.id);
  return Response.json(await studioStatus(auth.user.id));
}

/* --------------------------- Studio (pont MCP, public) -------------- */
// Les messages trop longs sont tronqués au lieu de faire échouer tout le poll.
const logEntry = z.object({
  level: z.string().optional().transform((v) => v?.slice(0, 20)),
  source: z.string().optional().transform((v) => v?.slice(0, 120)),
  message: z.string().transform((v) => v.slice(0, 2000)),
});
const pairing = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/, "Code de jumelage invalide.");

async function readRequestJson(request: Request): Promise<unknown | Response> {
  try { return await request.json(); }
  catch { return Response.json({ ok: false, error: "Corps JSON invalide." }, { status: 400 }); }
}

export async function studioPoll(request: Request): Promise<Response> {
  const raw = await readRequestJson(request);
  if (raw instanceof Response) return raw;
  const parsed = z.object({
    pairingCode: pairing,
    placeName: z.string().optional().transform((v) => v?.slice(0, 120)),
    placeId: z.number().int().min(0).optional(),
    studioVersion: z.string().optional().transform((v) => v?.slice(0, 60)),
    logs: z.array(logEntry).optional().transform((v) => v?.slice(-60)),
  }).safeParse(raw);
  if (!parsed.success) return Response.json({ ok: false, error: firstIssueMessage(parsed.error) }, { status: 400 });
  const input = parsed.data;
  const connection = await getConnectionByPairingCode(input.pairingCode);
  if (!connection) return Response.json({ ok: false, error: "Code de jumelage invalide ou désactivé. Régénère-le sur le site." }, { status: 404 });
  // Seul Luna Desktop pilote les codes de jumelage via son pont MCP local.
  await heartbeat(connection.id, { placeName: input.placeName ?? null, placeId: typeof input.placeId === "number" ? input.placeId : null, studioVersion: input.studioVersion ?? null });
  if (input.logs?.length) await pushLogs(connection.id, input.logs);
  if (Math.random() < 0.05) await pruneOldLogs();
  const pending = await pendingCommands(connection.id);
  return Response.json({ ok: true, commands: pending.map((c) => ({ id: c.id, type: c.type, payload: c.payload ?? {} })) });
}

export async function studioResult(request: Request): Promise<Response> {
  const raw = await readRequestJson(request);
  if (raw instanceof Response) return raw;
  const parsed = z.object({
    pairingCode: pairing, commandId: z.string().min(5).max(64), ok: z.boolean(),
    result: z.unknown().nullish(), erreur: z.string().nullish().transform((v) => v?.slice(0, 2000)),
  }).safeParse(raw);
  if (!parsed.success) return Response.json({ ok: false, error: firstIssueMessage(parsed.error) }, { status: 400 });
  const input = parsed.data;
  const connection = await getConnectionByPairingCode(input.pairingCode);
  if (!connection) return Response.json({ ok: false, error: "Connexion inconnue." }, { status: 404 });
  const payload: Record<string, unknown> = {};
  if (input.result && typeof input.result === "object" && !Array.isArray(input.result)) Object.assign(payload, input.result);
  else if (input.result !== undefined && input.result !== null) payload.valeur = input.result;
  if (input.erreur) payload.erreur = input.erreur;
  // Le pont peut répondre ok=true avec succes=false (commande refusée par Studio).
  const ok = input.ok && payload.succes !== false;
  const found = await completeCommand(connection.id, input.commandId, ok, payload);
  if (!found) return Response.json({ ok: false, error: "Commande inconnue." }, { status: 404 });
  return Response.json({ ok: true });
}

export async function studioLogs(request: Request): Promise<Response> {
  const raw = await readRequestJson(request);
  if (raw instanceof Response) return raw;
  const parsed = z.object({ pairingCode: pairing, logs: z.array(logEntry).min(1).transform((v) => v.slice(-60)) }).safeParse(raw);
  if (!parsed.success) return Response.json({ ok: false, error: firstIssueMessage(parsed.error) }, { status: 400 });
  const connection = await getConnectionByPairingCode(parsed.data.pairingCode);
  if (!connection) return Response.json({ ok: false, error: "Connexion inconnue." }, { status: 404 });
  return Response.json({ ok: true, count: await pushLogs(connection.id, parsed.data.logs) });
}


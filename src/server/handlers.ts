/**
 * Logique des routes /api — chargée uniquement côté serveur (import dynamique
 * depuis src/routes/api/*). Reprend fidèlement les routes de l'ancien site.
 */
import { z } from "zod";
import { clerkClient } from "@clerk/tanstack-react-start/server";
import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";
import { jsonError, readJsonBody, requireUser, sanitizeUserContent } from "@/server/api-utils";
import { loadUser, type LunaUser } from "@/server/auth";
import {
  debugSchema, gameplaySchema, generateSchema, missionPlanActionSchema, missionSchema,
  openrouterKeySchema, openrouterModelSchema, preferencesSchema, profileUpdateSchema,
  studioConnectionActionSchema, firstIssueMessage,
} from "@/lib/validation";
import { AI_RATE_LIMIT, rateLimit } from "@/server/rate-limit";
import { getSystemPrompt } from "@/server/prompts";
import { AiGatewayError, callLuna, extractJsonObject, OpenRouterError, type AiMessage } from "@/server/provider";
import { fetchOpenRouterModels, resolveUserOpenRouter, validateOpenRouterKey } from "@/server/openrouter";
import { demoDiagnose, demoGameplayReply, demoGenerate } from "@/server/demo";
import { encryptSecret, isCryptoConfigured, keyHint } from "@/server/crypto";
import { runMissionTurn, appendNewPlanMarkers } from "@/server/mission-agent";
import { cleanHistory, conversationPlans } from "@/server/mission-serialize";
import { listMissionActivities } from "@/server/mission-activities";
import { appendNewGameMarkers, conversationGameExports } from "@/server/game-exports";
import {
  completeCommand, createConnection, deactivateConnections, getActiveConnection,
  getConnectionByPairingCode, heartbeat, isAlive, pendingCommands, pruneOldLogs, pushLogs,
} from "@/server/studio-bridge";
import { buildStudioPluginSource } from "@/server/studio-plugin-source";
import { parsePreferences } from "@/server/preferences";
import type {
  AppPublicConfig, AssistantType, ConversationDetail, ConversationSummary, DiagnosisResult,
  GameplayReply, GenerationResult, MissionChatResponse, MissionHistory, ScriptLevel,
  StudioConnectionStatus, UserOpenRouterStatus, UserProfile, UserStats,
} from "@/lib/types";

const ASSISTANTS: AssistantType[] = ["mission", "atelier", "clinique", "gameplay"];
const asAssistant = (v: string): AssistantType => (ASSISTANTS.includes(v as AssistantType) ? (v as AssistantType) : "atelier");
const now = () => new Date().toISOString();

function aiError(error: unknown): Response {
  if (error instanceof OpenRouterError) return Response.json({ error: error.message, code: "OPENROUTER_ERROR" }, { status: 502 });
  if (error instanceof AiGatewayError) return Response.json({ error: error.message, code: "AI_ERROR" }, { status: error.status === 429 || error.status === 402 ? error.status : 502 });
  console.error("[Luna AI]", error);
  return Response.json({ error: "Erreur inattendue du serveur.", code: "SERVER_ERROR" }, { status: 500 });
}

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
  const cfg: AppPublicConfig = { robloxOAuthConfigured: false, byokCryptoConfigured: isCryptoConfigured(), aiProvider: "lovable", version: "1.1.0" };
  return Response.json(cfg);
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
  const description = sanitizeUserContent(input.description);
  const userContent = `<demande_utilisateur>\nDescription : ${description}\nType de script : ${input.scriptType}\nNiveau : ${LEVEL_LABEL[input.level]}\nPriorité : ${input.focus}\n</demande_utilisateur>\n\nRéponds uniquement avec l'objet JSON demandé dans tes instructions.`;
  let ai;
  try {
    ai = await callLuna(getSystemPrompt("atelier", userContent), [{ role: "user", content: userContent }], () => JSON.stringify(demoGenerate(description, input.scriptType, input.level)), (await resolveUserOpenRouter(user.id)) ?? undefined);
  } catch (e) { return aiError(e); }
  const json = extractJsonObject<Record<string, unknown>>(ai.content);
  const script = typeof json?.script === "string" && json.script.trim() ? json.script : null;
  if (!script) return jsonError(502, "La réponse du modèle est incomplète. Réessaie.", "AI_PARSE_ERROR");
  const result: GenerationResult = {
    conversationId: "", script,
    explication: asStr(json?.explication, "Explication indisponible."),
    emplacement: asStr(json?.emplacement, "Emplacement à déterminer selon ton projet."),
    remarques: strArr(json?.remarques, 6), provider: ai.provider, demo: ai.demo,
  };
  const id = await createConversation(user.id, "atelier", description.slice(0, 60) + (description.length > 60 ? "…" : ""),
    { scriptType: input.scriptType, level: input.level, focus: input.focus, provider: ai.provider, demo: ai.demo },
    [
      { role: "user", content: `[${input.scriptType} · ${LEVEL_LABEL[input.level]} · ${input.focus}]\n${description}` },
      { role: "assistant", content: JSON.stringify({ script: result.script, explication: result.explication, emplacement: result.emplacement, remarques: result.remarques }) },
    ]);
  return Response.json({ ...result, conversationId: id });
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
  const code = sanitizeUserContent(input.code);
  const errorMessage = sanitizeUserContent(input.errorMessage);
  const context = input.context ? sanitizeUserContent(input.context) : "";
  const userContent = `<cas_a_analyser>\nMessage d'erreur (Output Roblox Studio) :\n${errorMessage}\n\nCode source :\n\`\`\`lua\n${code}\n\`\`\`\n${context ? `\nContexte supplémentaire : ${context}\n` : ""}</cas_a_analyser>\n\nRéponds uniquement avec l'objet JSON demandé dans tes instructions.`;
  let ai;
  try {
    ai = await callLuna(getSystemPrompt("clinique", userContent), [{ role: "user", content: userContent }], () => JSON.stringify(demoDiagnose(code, errorMessage)), (await resolveUserOpenRouter(user.id)) ?? undefined);
  } catch (e) { return aiError(e); }
  const json = extractJsonObject<Record<string, unknown>>(ai.content);
  const codeCorrige = typeof json?.codeCorrige === "string" && json.codeCorrige.trim() ? json.codeCorrige : null;
  if (!codeCorrige) return jsonError(502, "La réponse du modèle est incomplète. Réessaie.", "AI_PARSE_ERROR");
  const result: DiagnosisResult = {
    conversationId: "", diagnostic: asStr(json?.diagnostic, "Diagnostic indisponible."),
    causeProbable: asStr(json?.causeProbable, "Cause non identifiée."), codeCorrige,
    explication: asStr(json?.explication, ""), emplacement: asStr(json?.emplacement, "Conserve l'emplacement actuel du script."),
    conseils: strArr(json?.conseils, 8), provider: ai.provider, demo: ai.demo,
  };
  const id = await createConversation(user.id, "clinique", `Bug : ${errorMessage.slice(0, 52)}${errorMessage.length > 52 ? "…" : ""}`,
    { provider: ai.provider, demo: ai.demo },
    [
      { role: "user", content: `Erreur : ${errorMessage}\n${context ? `Contexte : ${context}\n` : ""}\n\`\`\`lua\n${code}\n\`\`\`` },
      { role: "assistant", content: JSON.stringify({ diagnostic: result.diagnostic, causeProbable: result.causeProbable, codeCorrige: result.codeCorrige, explication: result.explication, emplacement: result.emplacement, conseils: result.conseils }) },
    ]);
  return Response.json({ ...result, conversationId: id });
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
  let ai;
  try {
    ai = await callLuna(getSystemPrompt("gameplay", message), [...history, { role: "user", content: message }], () => demoGameplayReply(message), (await resolveUserOpenRouter(user.id)) ?? undefined);
  } catch (e) { return aiError(e); }
  const pair = [{ role: "user", content: message }, { role: "assistant", content: ai.content }];
  if (!conversationId) {
    conversationId = await createConversation(user.id, "gameplay", message.slice(0, 60) + (message.length > 60 ? "…" : ""), { provider: ai.provider, demo: ai.demo }, pair);
  } else {
    await addMessages(conversationId, pair);
  }
  const reply: GameplayReply = { conversationId, reply: ai.content, provider: ai.provider, demo: ai.demo };
  return Response.json(reply);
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

async function finishTurn(conversationId: string, turnStart: Date, turn: Awaited<ReturnType<typeof runMissionTurn>>, closeRunning: boolean) {
  let reply = await appendNewPlanMarkers(conversationId, turn.reply, turnStart);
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
  const response: MissionChatResponse = { conversationId, reply, plans, activity: turn.activity, games: await conversationGameExports(conversationId), pendingPlanId: pending?.id ?? null, provider: turn.provider, demo: turn.demo };
  return Response.json(response);
}

export async function missionPost(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const parsed = await readJsonBody(request, missionSchema);
  if ("response" in parsed) return parsed.response;
  const input = parsed.data;
  const rl = limited(`mission:${user.id}`, "messages"); if (rl) return rl;
  const message = sanitizeUserContent(input.message);
  let conversationId: string;
  let history: AiMessage[] = [];
  if (input.conversationId) {
    const conv = await ownedConversation(input.conversationId, user.id);
    if (!conv) return jsonError(404, "Conversation introuvable.", "NOT_FOUND");
    conversationId = conv.id;
    history = cleanHistory(await lastMessages(conv.id, 14));
  } else {
    conversationId = await createConversation(user.id, "mission", message.slice(0, 60) + (message.length > 60 ? "…" : ""), null, []);
  }
  await addMessages(conversationId, [{ role: "user", content: message }]);
  const turnStart = new Date();
  let turn;
  try {
    turn = await runMissionTurn({ userId: user.id, conversationId, history, userMessage: message, thinkingMode: input.thinkingMode, openrouter: (await resolveUserOpenRouter(user.id)) ?? undefined });
  } catch (e) { return aiError(e); }
  return finishTurn(conversationId, turnStart, turn, false);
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
  const userMessage = accepted ? `[Système] Plan accepté : ${plan.title}` : `[Système] Plan refusé : ${plan.title}${cleanFeedback ? ` — commentaire : ${cleanFeedback}` : ""}`;
  await supabaseAdmin.from("action_plans").update({ status: accepted ? "accepted" : "refused", updated_at: now() }).eq("id", plan.id);
  const history = cleanHistory(await lastMessages(conversationId, 12));
  await addMessages(conversationId, [{ role: "user", content: userMessage }]);
  const modelMessage = accepted
    ? `[Système] L'utilisateur a ACCEPTÉ le plan « ${plan.title} ». Exécute-le MAINTENANT, sans reproposer un plan : pour chaque étape, appelle maj_etape avec statut "en_cours", réalise le travail, puis maj_etape avec "terminee" ou "echouee". Insère les scripts en un lot ou, pour un fichier de jeu, appelle creer_fichier_jeu. Termine par terminer_plan et un bilan court des résultats réels. Si un export .rbxlx a été créé, ne régénère pas son code dans la réponse : le téléchargement contient déjà les scripts complets.`
    : `[Système] L'utilisateur a REFUSÉ le plan « ${plan.title} ».${cleanFeedback ? ` Son commentaire : « ${cleanFeedback} ».` : ""} Propose un plan corrigé avec propose_plan (ou demande les précisions manquantes), puis réponds brièvement.`;
  const turnStart = new Date();
  let turn;
  try {
    turn = await runMissionTurn({ userId: user.id, conversationId, history, userMessage: modelMessage, thinkingMode, acceptedPlan: accepted, openrouter: (await resolveUserOpenRouter(user.id)) ?? undefined });
  } catch (e) {
    // L'exécution a échoué : le plan ne doit pas rester bloqué « en cours ».
    if (accepted) await supabaseAdmin.from("action_plans").update({ status: "cancelled", updated_at: now() }).eq("id", plan.id).eq("status", "accepted");
    return aiError(e);
  }
  return finishTurn(conversationId, turnStart, turn, true);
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
    generations: counts.atelier, bugs: counts.clinique, gameplay: counts.gameplay,
    total: rows.length, recent: summaries(recent, await messageCounts(recent.map((r) => r.id))),
  };
  return Response.json(s);
}

/* ------------------------------ Profil ------------------------------ */
function openrouterStatus(u: LunaUser): UserOpenRouterStatus {
  return { configured: Boolean(u.openrouterKeyEnc), keyHint: u.openrouterKeyHint, defaultModel: u.openrouterModel, verifiedAt: u.openrouterVerifiedAt, isFreeTier: null, usage: null, limit: null };
}

function toProfile(u: LunaUser): UserProfile {
  return {
    id: u.id, username: u.username, displayName: u.displayName, avatarUrl: u.avatarUrl, isDemo: false, robloxUserId: null,
    email: u.email, authProvider: "email", bio: u.bio, avatarColor: u.avatarColor, createdAt: u.createdAt,
    preferences: parsePreferences(JSON.stringify(u.preferences ?? {})), openrouter: openrouterStatus(u),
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
  return Response.json({ ok: true, profile: fresh ? toProfile(fresh) : null });
}

export async function preferencesPatch(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, preferencesSchema);
  if ("response" in parsed) return parsed.response;
  await supabaseAdmin.from("profiles").update({ preferences: parsed.data as never, updated_at: now() }).eq("id", auth.user.id);
  return Response.json({ ok: true, preferences: parsed.data });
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

/* ------------------------------ OpenRouter -------------------------- */
async function orStatus(userId: string) {
  const u = await loadUser(userId);
  return u ? openrouterStatus(u) : openrouterStatus({ openrouterKeyEnc: null, openrouterKeyHint: null, openrouterModel: null, openrouterVerifiedAt: null } as LunaUser);
}

export async function openrouterGet(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  return Response.json(await orStatus(auth.user.id));
}

export async function openrouterPost(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const user = auth.user;
  const limit = rateLimit(`openrouter-key:${user.id}`, 5, 60 * 1000);
  if (!limit.ok) return jsonError(429, `Trop de tentatives. Réessaie dans ${limit.retryAfterSeconds} secondes.`, "RATE_LIMITED");
  const parsed = await readJsonBody(request, openrouterKeySchema);
  if ("response" in parsed) return parsed.response;
  const apiKey = parsed.data.apiKey;
  let info;
  try { info = await validateOpenRouterKey(apiKey); }
  catch (e) { return jsonError(400, e instanceof Error ? e.message : "Validation impossible.", "OPENROUTER_KEY_INVALID"); }
  const encrypted = encryptSecret(apiKey);
  if (!encrypted) return jsonError(500, "Chiffrement indisponible côté serveur. Clé non enregistrée.", "CRYPTO_ERROR");
  const update: Record<string, unknown> = { openrouter_key_enc: encrypted, openrouter_key_hint: keyHint(apiKey), openrouter_verified_at: now() };
  if (!user.openrouterModel) {
    try { const first = (await fetchOpenRouterModels()).find((m) => m.free)?.id; if (first) update.openrouter_model = first; } catch { /* résolu à l'appel */ }
  }
  await supabaseAdmin.from("profiles").update(update as never).eq("id", user.id);
  return Response.json({ ok: true, status: await orStatus(user.id), keyInfo: info });
}

export async function openrouterPatch(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  if (!auth.user.openrouterKeyEnc) return jsonError(400, "Ajoute d'abord ta clé OpenRouter avant de choisir un modèle.", "NO_KEY");
  const parsed = await readJsonBody(request, openrouterModelSchema);
  if ("response" in parsed) return parsed.response;
  const model = parsed.data.model;
  let exists = false;
  try { exists = (await fetchOpenRouterModels()).some((m) => m.id === model); }
  catch { return jsonError(502, "Impossible de vérifier le modèle : OpenRouter est injoignable.", "OPENROUTER_UNREACHABLE"); }
  if (!exists) return jsonError(400, `Le modèle « ${model} » n'existe pas (ou plus) sur OpenRouter.`, "MODEL_NOT_FOUND");
  await supabaseAdmin.from("profiles").update({ openrouter_model: model }).eq("id", auth.user.id);
  return Response.json({ ok: true, status: await orStatus(auth.user.id) });
}

export async function openrouterDelete(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  await supabaseAdmin.from("profiles").update({ openrouter_key_enc: null, openrouter_key_hint: null, openrouter_model: null, openrouter_verified_at: null }).eq("id", auth.user.id);
  return Response.json({ ok: true, status: await orStatus(auth.user.id) });
}

export async function openrouterModels(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  try {
    const view = (await fetchOpenRouterModels()).map((m) => ({ id: m.id, name: m.name, contextLength: m.contextLength, free: m.free }));
    return Response.json({ models: view, total: view.length, freeCount: view.filter((m) => m.free).length });
  } catch (e) { return jsonError(502, e instanceof Error ? e.message : "Erreur inconnue.", "OPENROUTER_UNREACHABLE"); }
}

/* ------------------------------ Studio (site) ----------------------- */
async function studioStatus(userId: string): Promise<StudioConnectionStatus> {
  const c = (await getActiveConnection(userId)) ?? (await createConnection(userId));
  return { configured: true, pairingCode: c.pairingCode, connected: isAlive(c), placeName: c.placeName, placeId: c.placeId, lastSeenAt: c.lastSeenAt ? c.lastSeenAt.toISOString() : null };
}

export async function studioConnectionGet(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  return Response.json(await studioStatus(auth.user.id));
}

export async function studioConnectionPost(request: Request): Promise<Response> {
  const auth = await requireUser(request);
  if ("response" in auth) return auth.response;
  const parsed = await readJsonBody(request, studioConnectionActionSchema);
  if ("response" in parsed) return parsed.response;
  if (parsed.data.action === "regenerate") await createConnection(auth.user.id);
  else await deactivateConnections(auth.user.id);
  return Response.json(await studioStatus(auth.user.id));
}

/* ------------------------------ Studio (plugin, public) ------------- */
// Les messages trop longs sont tronqués au lieu de faire échouer tout le poll.
const logEntry = z.object({
  level: z.string().optional().transform((v) => v?.slice(0, 20)),
  source: z.string().optional().transform((v) => v?.slice(0, 120)),
  message: z.string().transform((v) => v.slice(0, 2000)),
});
const pairing = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/, "Code de jumelage invalide.");

async function readPluginBody(request: Request): Promise<unknown | Response> {
  try { return await request.json(); }
  catch { return Response.json({ ok: false, error: "Corps JSON invalide." }, { status: 400 }); }
}

export async function studioPoll(request: Request): Promise<Response> {
  const raw = await readPluginBody(request);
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
  await heartbeat(connection.id, { placeName: input.placeName ?? null, placeId: typeof input.placeId === "number" ? input.placeId : null, studioVersion: input.studioVersion ?? null });
  if (input.logs?.length) await pushLogs(connection.id, input.logs);
  if (Math.random() < 0.05) await pruneOldLogs();
  const pending = await pendingCommands(connection.id);
  return Response.json({ ok: true, commands: pending.map((c) => ({ id: c.id, type: c.type, payload: c.payload ?? {} })) });
}

export async function studioResult(request: Request): Promise<Response> {
  const raw = await readPluginBody(request);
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
  // Le plugin peut répondre ok=true avec succes=false (commande refusée par Studio).
  const ok = input.ok && payload.succes !== false;
  const found = await completeCommand(connection.id, input.commandId, ok, payload);
  if (!found) return Response.json({ ok: false, error: "Commande inconnue." }, { status: 404 });
  return Response.json({ ok: true });
}

export async function studioLogs(request: Request): Promise<Response> {
  const raw = await readPluginBody(request);
  if (raw instanceof Response) return raw;
  const parsed = z.object({ pairingCode: pairing, logs: z.array(logEntry).min(1).transform((v) => v.slice(-60)) }).safeParse(raw);
  if (!parsed.success) return Response.json({ ok: false, error: firstIssueMessage(parsed.error) }, { status: 400 });
  const connection = await getConnectionByPairingCode(parsed.data.pairingCode);
  if (!connection) return Response.json({ ok: false, error: "Connexion inconnue." }, { status: 404 });
  return Response.json({ ok: true, count: await pushLogs(connection.id, parsed.data.logs) });
}

export async function studioPlugin(request: Request): Promise<Response> {
  const origin = new URL(request.url).searchParams.get("origin") ?? undefined;
  return new Response(buildStudioPluginSource(origin), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Content-Disposition": 'attachment; filename="LunaStudio.lua"', "Cache-Control": "no-store" },
  });
}

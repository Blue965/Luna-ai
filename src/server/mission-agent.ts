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
 *   2. à l'exécution d'un plan accepté (POST /api/ai/mission/plan).
 */
import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";
import { extractJsonObject, callLuna, type AiMessage } from "@/server/provider";
import { getSystemPrompt } from "@/server/prompts";
import type { UserOpenRouterContext } from "@/server/openrouter";
import type { AiProviderId, MissionActivity } from "@/lib/types";
import { executeMissionTool, getAliveForUser, type ToolContext } from "@/server/tools";
import { sanitizeUserContent } from "@/server/api-utils";
import { needsPlanProposal, type ThinkingMode } from "@/lib/mission-options";

const MAX_ITERATIONS = 30;
const MAX_TOOL_RESULT_CHARS = 6000;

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
  openrouter?: UserOpenRouterContext;
  thinkingMode?: ThinkingMode;
  /** Verified acceptance from the plan handler, not a client option. */
  acceptedPlan?: boolean;
}

export interface MissionTurnOutput {
  reply: string;
  activity: MissionActivity[];
  provider: AiProviderId;
  demo: boolean;
}

/* ------------------------------------------------------------------ */
/* Mode démo                                                           */
/* ------------------------------------------------------------------ */

const DEMO_PLAN_TRIGGERS =
  /(plan|script|cr[éeé]|ajoute|impl[ée]mente|syst[èe]me|corrige|am[ée]liore|ajouter|construis)/i;

function demoReplyFor(message: string): string {
  return `⚠️ **Mode démonstration** — aucun fournisseur IA actif pour répondre vraiment.

Avec une clé IA configurée, je pourrais :
1. Analyser ta demande : « ${sanitizeUserContent(message).slice(0, 140)} »
2. Te proposer un **plan de match** accepté en un clic, avec ses étapes affichées en direct
3. Utiliser mes **outils Roblox** : lister tes jeux publics, lancer un playtest via le plugin Studio, lire la console Output

**Pour activer le vrai chat Luna :** ouvre **Paramètres → Clé OpenRouter**, colle ta clé gratuite (openrouter.ai/keys) et choisis un modèle.`;
}

/** Plan de démonstration créé en mode démo pour montrer le flux d'acceptation. */
async function maybeCreateDemoPlan(
  message: string,
  ctx: ToolContext
): Promise<{ id: string; title: string } | null> {
  if (!DEMO_PLAN_TRIGGERS.test(message)) return null;
  const { data: plan } = await supabaseAdmin.from("action_plans").insert({
      conversation_id: ctx.conversationId,
      user_id: ctx.userId,
      title: "Plan de démonstration",
      steps: ([
        { description: "Analyser ta demande et le contexte du jeu", status: "en_attente" },
        { description: "Rédiger le script Luau commenté", status: "en_attente" },
        { description: "Expliquer l'emplacement dans Roblox Studio", status: "en_attente" },
        { description: "Lancer un playtest et vérifier la console", status: "en_attente" },
      ]),
      status: "proposed",
  }).select("id,title").single();
  return plan ? { id: plan.id, title: plan.title } : null;
}

/* ------------------------------------------------------------------ */
/* Boucle principale                                                   */
/* ------------------------------------------------------------------ */

export async function runMissionTurn(input: MissionTurnInput): Promise<MissionTurnOutput> {
  const ctx: ToolContext = { userId: input.userId, conversationId: input.conversationId };
  const activity: MissionActivity[] = [];

  // Contexte dynamique : l'état du plugin Studio est injecté à chaque tour.
  const connection = await getAliveForUser(input.userId);
  const studioContext = connection
    ? `Plugin Roblox Studio : connecté au lieu « ${connection.placeName ?? "inconnu"} » (placeId ${connection.placeId ?? "?"}).`
    : "Plugin Roblox Studio : NON connecté (les outils studio_* échoueront ; si nécessaire, explique le jumelage via le bouton « Roblox Studio »).";
  const dateContext = `Date du jour : ${new Date().toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}.`;

  // Rappel déterministe pour les demandes de création/modification : le
  // premier outil DOIT être propose_plan (les modèles l'oublient parfois).
  const planHint = needsPlanProposal(input.userMessage, input.acceptedPlan === true)
    ? "RAPPEL OBLIGATOIRE : cette demande implique de créer ou modifier quelque chose → ton PREMIER appel d'outil doit être propose_plan, AVANT de répondre. Ne rédige jamais le plan en markdown."
    : "";

  const skillContext = [
    ...input.history.filter((message) => message.role === "user").slice(-4).map((message) => message.content),
    input.userMessage,
  ].join("\n");
  const systemPrompt = getSystemPrompt("mission", skillContext);

  const messages: AiMessage[] = [
    ...input.history,
    {
      role: "user",
      content: `${input.userMessage}\n\n[Contexte serveur] ${studioContext} ${dateContext}${planHint ? ` ${planHint}` : ""}`,
    },
  ];

  let reply = "";
  let provider: AiProviderId = "demo";
  let demo = true;

  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    const aiResult = await callLuna(
      systemPrompt,
      messages,
      () => JSON.stringify({ action: "reponse", contenu: demoReplyFor(input.userMessage) }),
      input.openrouter,
      input.thinkingMode ?? "standard"
    );
    provider = aiResult.provider;
    demo = aiResult.demo;

    // Mode démo : réponse directe (hors protocole) + éventuel plan de démo.
    if (aiResult.demo) {
      reply = demoReplyFor(input.userMessage);
      const demoPlan = await maybeCreateDemoPlan(input.userMessage, ctx);
      if (demoPlan) {
        activity.push({
          id: `act-demo-${Date.now()}`,
          tool: "propose_plan",
          label: `Plan proposé : ${demoPlan.title}`,
          detail: "Démonstration — en attente d'acceptation.",
          status: "ok",
        });
        reply += `\n\n[[PLAN:${demoPlan.id}]]`;
      }
      break;
    }

    let parsed = extractJsonObject<{
      action?: string;
      outil?: string;
      args?: Record<string, unknown>;
      message?: string;
      contenu?: string;
    }>(aiResult.content);

    // Extraction tolérante : JSON d'outil noyé dans du texte parasite.
    if (!parsed?.action) {
      const balanced = extractActionJson(aiResult.content);
      if (balanced) {
        try {
          parsed = JSON.parse(balanced) as typeof parsed;
        } catch {
          parsed = null;
        }
      }
    }

    // Appel d'outil : exécution réelle + réinjection du résultat.
    if (parsed?.action === "outil" && typeof parsed.outil === "string") {
      const { outcome, activity: act } = await executeMissionTool(
        parsed.outil,
        parsed.args ?? {},
        ctx
      );
      activity.push(act);
      messages.push({ role: "assistant", content: aiResult.content.slice(0, 4000) });
      messages.push({
        role: "user",
        content: `[Résultat outil ${parsed.outil}] ${JSON.stringify(outcome.data ?? { succes: outcome.ok }).slice(0, parsed.outil === "studio_lire_script" ? 40_000 : MAX_TOOL_RESULT_CHARS)}`,
      });
      continue;
    }

    // Réponse finale : enveloppe JSON historique {"action":"reponse",…}.
    if (parsed?.action === "reponse" && typeof parsed.contenu === "string" && parsed.contenu.trim()) {
      reply = parsed.contenu.trim();
      break;
    }

    // Un appel d'outil a visiblement été tenté mais reste illisible :
    // un rappel strict, puis la boucle repart.
    if (aiResult.content.includes('{"action"') && iteration < MAX_ITERATIONS - 1) {
      messages.push(
        { role: "assistant", content: aiResult.content.slice(0, 4000) },
        {
          role: "user",
          content: '[SYSTÈME] Ton JSON d\'appel d\'outil était illisible. Renvoie UNIQUEMENT l\'objet JSON valide {"action":"outil","outil":"…","args":{…},"message":"…"}, sans AUCUN texte avant ou après, guillemets correctement échappés.',
        }
      );
      continue;
    }

    // Protocole hybride : tout texte qui n'est pas un appel d'outil est la
    // réponse finale en markdown, montrée telle quelle à l'utilisateur
    // (purge des éventuels objets JSON d'outil résiduels).
    reply = stripToolJson(aiResult.content.trim());
    break;
  }

  if (!reply) {
    reply = "Je n'ai pas pu terminer cette demande (trop d'étapes). Reformule ou découpe-la en plusieurs messages.";
  }

  return { reply, activity, provider, demo };
}

/* ------------------------------------------------------------------ */
/* Marqueurs de plan                                                   */
/* ------------------------------------------------------------------ */

/**
 * Ajoute les marqueurs [[PLAN:id]] des plans créés pendant CE tour
 * à la fin de la réponse — le client les remplace par des cartes de plan.
 */
export async function appendNewPlanMarkers(
  conversationId: string,
  reply: string,
  since: Date
): Promise<string> {
  const { data } = await supabaseAdmin.from("action_plans").select("id")
    .eq("conversation_id", conversationId).gte("created_at", since.toISOString()).order("created_at", { ascending: true });
  const newPlans = data ?? [];
  if (newPlans.length === 0) return reply;
  return reply + "\n\n" + newPlans.map((p) => `[[PLAN:${p.id}]]`).join("\n\n");
}

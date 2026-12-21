/**
 * Outils du Chat Luna — exécution côté serveur.
 *
 * Le modèle IA choisit un outil via le protocole JSON (voir MISSION_SYSTEM_PROMPT) ;
 * cette fonction l'exécute réellement (API Roblox, pont Studio, plan d'action)
 * et renvoie un résultat lisible injecté dans la conversation suivante.
 *
 * Chaque exécution produit aussi une « activité » affichée dans le fil du chat
 * pour que l'utilisateur voie ce que Luna fait en temps réel.
 */
import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";
import {
  enqueueCommand,
  getActiveConnection,
  getRecentLogs,
  isAlive,
} from "@/server/studio-bridge";
import { attachGameIcons, formatCompactNumber, listUserPublicGames, resolveRobloxUser } from "@/server/roblox-games";
import type { MissionActivity, PlanStep, PlanStepStatus } from "@/lib/types";
import { createObjectsSchema, executeLuauSchema, insertScriptsSchema, multiEditSchema, readScriptSchema, MUTATING_STUDIO_TOOLS } from "@/lib/studio-tool-validation";
import { finishMissionActivity, startMissionActivity } from "@/server/mission-activities";
import { gameExportSpecSchema } from "@/lib/game-export";
import { createGameExport } from "@/server/game-exports";
import { createQuestionnaire } from "@/lib/mission-questions";

export interface ToolContext {
  userId: string;
  conversationId: string;
}

export interface ToolOutcome {
  ok: boolean;
  /** Libellé d'activité affiché dans le fil (ex. « Playtest lancé »). */
  label: string;
  /** Détail court affiché sous le libellé (résultat ou erreur). */
  detail?: string;
  /** Données sérialisables renvoyées au modèle comme résultat d'outil. */
  data?: unknown;
  /** Vrai si l'activité doit apparaître en erreur dans le fil. */
  isError?: boolean;
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1) + "…";
}

function runningLabel(tool: string, args: Record<string, unknown>): string {
  if (tool === "studio_inserer_scripts") {
    const count = Array.isArray(args.scripts) ? args.scripts.length : 0;
    return `Insertion groupée de ${count || "plusieurs"} script(s) dans Studio…`;
  }
  const labels: Record<string, string> = {
    lister_jeux_roblox: "Recherche des jeux Roblox…",
    studio_statut: "Vérification de la connexion Studio…",
    studio_playtest: "Commande de playtest envoyée à Studio…",
    studio_logs: "Lecture de la console Studio…",
    studio_arborescence: "Lecture de l’arborescence Studio…",
    studio_inserer_script: "Insertion du script dans Studio…",
    studio_lire_script: "Lecture du script dans Studio…",
    studio_selection: "Lecture de la sélection Studio…",
    studio_multi_edit: "Multi-edit en cours dans Studio…",
    studio_creer_objets: "Création groupée d’objets 3D dans Studio…",
    studio_execute_luau: "En attente de la confirmation dans Studio…",
    propose_plan: "Création du plan d’action…",
    poser_questions: "Préparation des questions…",
    maj_etape: "Mise à jour du plan…",
    terminer_plan: "Clôture du plan…",
    creer_fichier_jeu: "Création du fichier de jeu .rbxlx…",
  };
  return labels[tool] ?? `Exécution de ${tool.slice(0, 50)}…`;
}

/* ------------------------------------------------------------------ */
/* Outil : lister_jeux_roblox                                          */
/* ------------------------------------------------------------------ */

async function toolListerJeux(args: Record<string, unknown>): Promise<ToolOutcome> {
  const pseudo = typeof args.pseudo === "string" ? args.pseudo.trim() : "";
  if (!pseudo) {
    return { ok: false, label: "Recherche de jeux Roblox", detail: "Pseudo manquant.", isError: true };
  }

  const user = await resolveRobloxUser(pseudo);
  if (!user) {
    return {
      ok: true,
      label: `Recherche du compte « ${truncate(pseudo, 30)} »`,
      detail: "Compte introuvable sur Roblox.",
      data: { trouve: false, message: `Aucun compte Roblox nommé « ${pseudo} ». Vérifie le pseudo exact.` },
    };
  }

  const games = await listUserPublicGames(user.userId, 10);
  await attachGameIcons(games);

  const detail =
    games.length === 0
      ? `${user.displayName} n'a aucun jeu public.`
      : `${games.length} jeu(x) public(s) : ${games.slice(0, 4).map((g) => g.name).join(", ")}`;

  return {
    ok: true,
    label: `Jeux de ${user.displayName}`,
    detail,
    data: {
      compte: { pseudo: user.username, affichage: user.displayName, userId: user.userId },
      nbJeux: games.length,
      jeux: games.map((g) => ({
        nom: g.name,
        placeId: g.placeId,
        visites: g.visits,
        joueursEnLigne: g.playing,
        derniereMaj: g.updated,
        icone: g.iconUrl,
        lien: g.placeId ? `https://www.roblox.com/games/${g.placeId}` : null,
      })),
      formatage: { visites: (n: number | null) => formatCompactNumber(n) },
    },
  };
}

/* ------------------------------------------------------------------ */
/* Outils Roblox Studio (via le plugin)                                */
/* ------------------------------------------------------------------ */

async function toolStudioLogs(args: Record<string, unknown>, connectionId: string): Promise<ToolOutcome> {
  const nombre = typeof args.nombre === "number" && args.nombre > 0 ? Math.min(args.nombre, 60) : 20;
  const logs = await getRecentLogs(connectionId, nombre);
  const text = logs
    .map((l) => `[${l.level}] ${l.source ? l.source + " : " : ""}${truncate(l.message, 300)}`)
    .join("\n");
  return {
    ok: true,
    label: `Lecture de la console Studio (${logs.length} lignes)`,
    detail: text ? truncate(text, 160) : "Console vide.",
    data: { lignes: logs, texte: text || "(console vide)" },
  };
}

async function toolStudioPlaytest(
  args: Record<string, unknown>,
  connectionId: string
): Promise<ToolOutcome> {
  const action = args.action === "arreter" ? "arreter" : "demarrer";
  const outcome = await enqueueCommand(
    connectionId,
    action === "arreter" ? "playtest_stop" : "playtest_start",
    {},
    20_000
  );

  if (!outcome.ok) {
    const detail =
      outcome.error === "timeout"
        ? "Le plugin n'a pas répondu (vérifie qu'il est connecté dans Studio)."
        : outcome.error ?? "Échec inconnu.";
    return {
      ok: false,
      label: action === "arreter" ? "Arrêt du playtest" : "Lancement du playtest",
      detail,
      data: { succes: false, erreur: detail },
      isError: true,
    };
  }

  // Après un démarrage : on laisse quelques secondes aux scripts pour produire
  // de la sortie, puis on joint les premières lignes de console.
  let logsSuffix = "";
  if (action === "demarrer") {
    await new Promise((resolve) => setTimeout(resolve, 3500));
    const logs = await getRecentLogs(connectionId, 15);
    if (logs.length > 0) {
      logsSuffix =
        "\nSortie console récente :\n" +
        logs.map((l) => `[${l.level}] ${truncate(l.message, 240)}`).join("\n");
    }
  }

  const result = (outcome.result ?? {}) as { message?: string };
  return {
    ok: true,
    label: action === "arreter" ? "Playtest arrêté" : "Playtest lancé dans Studio",
    detail: result.message ?? (action === "arreter" ? "Session terminée." : "Session en cours."),
    data: { succes: true, message: result.message ?? "", console: logsSuffix.trim() || "(aucune sortie)" },
  };
}

async function toolStudioArborescence(connectionId: string): Promise<ToolOutcome> {
  const outcome = await enqueueCommand(connectionId, "get_hierarchy", {}, 20_000);
  if (!outcome.ok) {
    const detail =
      outcome.error === "timeout"
        ? "Le plugin n'a pas répondu (vérifie qu'il est connecté dans Studio)."
        : outcome.error ?? "Échec inconnu.";
    return { ok: false, label: "Lecture de l'arborescence", detail, isError: true, data: { succes: false } };
  }
  const result = (outcome.result ?? {}) as { arbre?: string; lieu?: string };
  return {
    ok: true,
    label: `Arborescence du lieu ${result.lieu ?? "ouvert"}`,
    detail: result.arbre ? truncate(result.arbre.split("\n")[0], 140) : "Arborescence vide.",
    data: { arbre: result.arbre ?? "", lieu: result.lieu ?? null },
  };
}

const SCRIPT_TYPES = ["Script", "LocalScript", "ModuleScript"] as const;

async function toolStudioInserer(args: Record<string, unknown>, connectionId: string): Promise<ToolOutcome> {
  const chemin = typeof args.chemin === "string" ? args.chemin.trim().replace(/^game[./]/, "") : "";
  const nom = typeof args.nom === "string" ? args.nom.trim().slice(0, 80) : "";
  const type = SCRIPT_TYPES.includes(args.type as never) ? (args.type as string) : "Script";
  const code = typeof args.code === "string" ? args.code : "";
  if (!chemin || !nom || !code.trim()) {
    return { ok: false, label: "Insertion du script", detail: "chemin, nom et code sont obligatoires.", isError: true, data: { succes: false, erreur: "Arguments manquants : chemin, nom, code." } };
  }
  if (code.length > 150_000) {
    return { ok: false, label: `Insertion de ${nom}`, detail: "Script trop long.", isError: true, data: { succes: false, erreur: "Script trop long (150 000 caractères max) : découpe-le en ModuleScripts." } };
  }
  const outcome = await enqueueCommand(connectionId, "insert_script", { chemin, nom, type, code }, 25_000);
  if (!outcome.ok) {
    const detail = outcome.error === "timeout" ? "Le plugin n'a pas répondu (vérifie qu'il est connecté et à jour dans Studio)." : outcome.error ?? "Échec inconnu.";
    return { ok: false, label: `Insertion de ${nom}`, detail, isError: true, data: { succes: false, erreur: detail } };
  }
  const result = (outcome.result ?? {}) as { message?: string; chemin?: string };
  return { ok: true, label: `${type} « ${nom} » inséré dans Studio`, detail: result.chemin ?? chemin, data: { succes: true, ...result } };
}

async function toolCreerFichierJeu(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const parsed = gameExportSpecSchema.safeParse(args);
  if (!parsed.success) {
    const detail = parsed.error.issues[0]?.message ?? "Structure du jeu invalide.";
    return { ok: false, isError: true, label: "Export du jeu refusé", detail, data: { succes: false, erreur: detail } };
  }
  const spec = parsed.data;
  const scriptTypes = new Set(spec.scripts.map((script) => script.type));
  const modelNames = new Set(spec.parts.map((part) => part.modele).filter(Boolean));
  const scriptChars = spec.scripts.reduce((total, script) => total + script.code.length, 0);
  const qualityIssues: string[] = [];
  if (spec.scripts.length < 4) qualityIssues.push("au moins 4 scripts complets (serveur, client, UI et systèmes)");
  if (spec.parts.length < 40) qualityIssues.push("au moins 40 éléments de scène");
  if (!scriptTypes.has("Script")) qualityIssues.push("un Script serveur autoritaire");
  if (!scriptTypes.has("LocalScript")) qualityIssues.push("un LocalScript pour l'interface ou les contrôles");
  if (modelNames.size < 3) qualityIssues.push("au moins 3 modèles 3D regroupés");
  if (scriptChars < 12_000) qualityIssues.push("plus de code réel, sans TODO ni fonctions vides");

  if (qualityIssues.length > 0) {
    return {
      ok: false,
      isError: true,
      label: "Jeu trop léger pour un export complet",
      detail: `Ajoute ${qualityIssues.join(", ")}.`,
      data: {
        succes: false,
        erreur: `Export refusé par le contrôle qualité Luna : ${qualityIssues.join("; ")}.`,
        score: {
          scripts: spec.scripts.length,
          elements: spec.parts.length,
          modeles: modelNames.size,
          caracteresCode: scriptChars,
        },
      },
    };
  }
  try {
    const game = await createGameExport(ctx, parsed.data);
    return {
      ok: true,
      label: `Jeu « ${truncate(game.title, 60)} » exporté en .rbxlx`,
      detail: `${game.scriptCount} scripts · ${game.partCount} éléments de scène`,
      data: { succes: true, exportId: game.id, fichier: game.fileName, scripts: game.scriptCount, elements: game.partCount, consigne: "Le fichier est prêt. Termine par une réponse courte ; le lien de téléchargement sera affiché automatiquement." },
    };
  } catch (error) {
    const detail = error instanceof Error ? truncate(error.message, 180) : "Export impossible.";
    return { ok: false, isError: true, label: "Échec de l’export .rbxlx", detail, data: { succes: false, erreur: detail } };
  }
}

/* ------------------------------------------------------------------ */
/* Outils plan d'action                                                */
/* ------------------------------------------------------------------ */

const STEP_STATUSES: PlanStepStatus[] = ["en_attente", "en_cours", "terminee", "echouee"];

function parseSteps(raw: unknown): PlanStep[] {
  return Array.isArray(raw) ? (raw as PlanStep[]) : [];
}

async function currentAcceptedPlan(conversationId: string, userId: string) {
  const { data } = await supabaseAdmin.from("action_plans").select("*")
    .eq("conversation_id", conversationId).eq("user_id", userId).eq("status", "accepted")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  return data;
}

async function toolProposePlan(
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<ToolOutcome> {
  const titre = typeof args.titre === "string" ? args.titre.trim().slice(0, 120) : "";
  const etapes = Array.isArray(args.etapes)
    ? args.etapes.filter((e): e is string => typeof e === "string" && e.trim().length > 0).slice(0, 7)
    : [];

  if (!titre || etapes.length < 2) {
    return {
      ok: false,
      label: "Proposition de plan",
      detail: "Titre ou étapes manquants.",
      isError: true,
      data: { succes: false, erreur: "propose_plan exige un titre et au moins 2 étapes." },
    };
  }

  const { data: plan, error: planError } = await supabaseAdmin.from("action_plans").insert({
    conversation_id: ctx.conversationId,
    user_id: ctx.userId,
    title: titre,
    steps: etapes.map((description) => ({ description: description.slice(0, 300), status: "en_attente" })),
    status: "proposed",
  }).select("id").single();
  if (planError || !plan) {
    return { ok: false, label: "Proposition de plan", detail: "Enregistrement impossible.", isError: true, data: { succes: false } };
  }

  // Un seul plan proposé actif à la fois : on annule les anciens non traités.
  await supabaseAdmin.from("action_plans").update({ status: "cancelled" })
    .eq("conversation_id", ctx.conversationId).eq("status", "proposed").neq("id", plan.id);

  return {
    ok: true,
    label: `Plan proposé : ${truncate(titre, 60)}`,
    detail: `${etapes.length} étapes — en attente d'acceptation.`,
    data: {
      succes: true,
      planId: plan.id,
      etapes,
      consigne:
        "Plan proposé et montré à l'utilisateur. NE COMMENCE PAS l'exécution. Réponds maintenant (action \"reponse\") avec un court message qui présente le plan et invite l'utilisateur à appuyer sur « Accepter le plan ».",
    },
  };
}

async function toolMajEtape(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const plan = await currentAcceptedPlan(ctx.conversationId, ctx.userId);
  if (!plan) {
    return {
      ok: false,
      label: "Mise à jour d'étape",
      detail: "Aucun plan accepté.",
      isError: true,
      data: { succes: false, erreur: "Aucun plan accepté en cours." },
    };
  }

  const index = typeof args.index === "number" ? Math.floor(args.index) : 0;
  const statut = typeof args.statut === "string" ? (args.statut as PlanStepStatus) : "en_cours";
  const note = typeof args.note === "string" ? args.note.trim().slice(0, 300) : undefined;
  if (!STEP_STATUSES.includes(statut) || statut === "en_attente") {
    return {
      ok: false,
      label: "Mise à jour d'étape",
      detail: "Statut invalide.",
      isError: true,
      data: { succes: false, erreur: "statut doit être en_cours, terminee ou echouee." },
    };
  }

  const steps = parseSteps(plan.steps);
  if (index < 1 || index > steps.length) {
    return {
      ok: false,
      label: "Mise à jour d'étape",
      detail: `Index ${index} hors limites (${steps.length} étapes).`,
      isError: true,
      data: { succes: false, erreur: `index doit être entre 1 et ${steps.length}.` },
    };
  }

  steps[index - 1] = { ...steps[index - 1], status: statut, ...(note ? { note } : {}) };
  await supabaseAdmin.from("action_plans").update({ steps: steps as never, updated_at: new Date().toISOString() }).eq("id", plan.id);

  return {
    ok: true,
    label: `Étape ${index}/${steps.length} : ${statut === "terminee" ? "terminée" : statut === "echouee" ? "échouée" : "en cours"}`,
    detail: truncate(steps[index - 1].description, 100),
    data: { succes: true, etape: index, statut, planId: plan.id },
  };
}

async function toolTerminerPlan(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
  const plan = await currentAcceptedPlan(ctx.conversationId, ctx.userId);
  if (!plan) {
    return {
      ok: false,
      label: "Clôture du plan",
      detail: "Aucun plan accepté.",
      isError: true,
      data: { succes: false, erreur: "Aucun plan accepté en cours." },
    };
  }
  const resume = typeof args.resume === "string" ? args.resume.trim().slice(0, 400) : "";
  await supabaseAdmin.from("action_plans").update({ status: "completed", updated_at: new Date().toISOString() }).eq("id", plan.id);
  return {
    ok: true,
    label: "Plan terminé",
    detail: truncate(resume || plan.title, 120),
    data: { succes: true, planId: plan.id, resume },
  };
}

/* ------------------------------------------------------------------ */
/* Outil : poser_questions (questionnaire à cocher)                    */
/* ------------------------------------------------------------------ */

async function toolPoserQuestions(args: Record<string, unknown>): Promise<ToolOutcome> {
  const result = createQuestionnaire(args);
  if ("error" in result) {
    return {
      ok: false,
      isError: true,
      label: "Questions non préparées",
      detail: result.error,
      data: { succes: false, erreur: result.error },
    };
  }
  const { questionnaire } = result;
  return {
    ok: true,
    label: `Questions préparées (${questionnaire.questions.length})`,
    detail: questionnaire.title,
    data: {
      succes: true,
      questionnaire,
      consigne:
        "Questionnaire affiché à l'utilisateur. N'appelle aucun autre outil et n'exécute rien pour l'instant : termine ton tour par une réponse courte (1 à 2 phrases) qui invite l'utilisateur à cocher ses réponses.",
    },
  };
}

/* ------------------------------------------------------------------ */
/* Répartiteur principal                                               */
/* ------------------------------------------------------------------ */

/**
 * Réalise l'outil demandé. Les outils studio_* vérifient d'abord la connexion
 * vivante du plugin pour produire des erreurs claires.
 */
export async function executeMissionTool(
  tool: string,
  args: Record<string, unknown>,
  ctx: ToolContext
): Promise<{ outcome: ToolOutcome; activity: MissionActivity }> {
  let outcome: ToolOutcome;

  const requiresAcceptedPlan = MUTATING_STUDIO_TOOLS.has(tool) || tool === "creer_fichier_jeu";
  if (requiresAcceptedPlan && !(await currentAcceptedPlan(ctx.conversationId, ctx.userId))) {
    const rejected: ToolOutcome = { ok: false, isError: true, label: "Autorisation requise", detail: "Accepte d'abord le plan de Luna.", data: { succes: false, erreur: "Aucun plan accepté pour cette conversation et cet utilisateur. Propose un plan et attends son acceptation." } };
    return { outcome: rejected, activity: { id: crypto.randomUUID(), tool, label: rejected.label, detail: rejected.detail, status: "error" } };
  }

  const activityId = await startMissionActivity(ctx, tool, runningLabel(tool, args));
  try {
    switch (tool) {
    case "lister_jeux_roblox":
      outcome = await toolListerJeux(args);
      break;
    case "studio_statut": {
      const connection = await getAliveForUser(ctx.userId);
      if (!connection) {
        outcome = {
          ok: true,
          label: "Vérification de Roblox Studio",
          detail: "Plugin non connecté.",
          data: {
            connecte: false,
            message:
              "Le plugin Roblox Studio n'est pas connecté. Explique à l'utilisateur comment le connecter : bouton « Roblox Studio » dans le chat → télécharger le plugin → coller l'URL et le code de jumelage dans Studio.",
          },
        };
      } else {
        outcome = {
          ok: true,
          label: "Vérification de Roblox Studio",
          detail: `Connecté — ${connection.placeName ?? "lieu inconnu"}`,
          data: {
            connecte: true,
            lieu: connection.placeName,
            placeId: connection.placeId,
            versionStudio: connection.studioVersion,
          },
        };
      }
      break;
    }
    case "studio_inserer_script":
    case "studio_inserer_scripts":
    case "studio_lire_script":
    case "studio_selection":
    case "studio_multi_edit":
    case "studio_creer_objets":
    case "studio_execute_luau":
    case "studio_playtest":
    case "studio_logs":
    case "studio_arborescence": {
      const connection = await getAliveForUser(ctx.userId);
      if (!connection) {
        outcome = {
          ok: false,
          label: tool === "studio_playtest" ? "Playtest" : tool === "studio_logs" ? "Console Studio" : "Arborescence",
          detail: "Plugin Roblox Studio non connecté.",
          data: {
            succes: false,
            erreur:
              "Le plugin Roblox Studio n'est pas connecté. L'utilisateur doit l'installer et le jumeler (bouton « Roblox Studio » dans le chat).",
          },
          isError: true,
        };
      } else if (["studio_lire_script", "studio_selection", "studio_multi_edit", "studio_execute_luau", "studio_creer_objets"].includes(tool)) {
        const schema = tool === "studio_multi_edit" ? multiEditSchema : tool === "studio_execute_luau" ? executeLuauSchema : tool === "studio_creer_objets" ? createObjectsSchema : readScriptSchema;
        const parsed = tool === "studio_selection" ? { success: true as const, data: {} } : schema.safeParse(args);
        if (!parsed.success) {
          outcome = { ok: false, isError: true, label: "Commande Studio invalide", detail: parsed.error.issues[0]?.message ?? "Arguments invalides.", data: { succes: false, erreur: "Arguments invalides : utilise les chemins exacts et le format documenté." } };
        } else {
          const command = tool === "studio_multi_edit" ? "multi_edit" : tool === "studio_execute_luau" ? "execute_luau" : tool === "studio_creer_objets" ? "create_objects" : tool === "studio_selection" ? "get_selection" : "read_script";
          const label = tool === "studio_multi_edit" ? "Multi-edit Studio" : tool === "studio_execute_luau" ? "Exécution Luau confirmée dans Studio" : tool === "studio_creer_objets" ? "Création d’objets 3D" : tool === "studio_selection" ? "Sélection Studio" : "Lecture du script Studio";
          const result = await enqueueCommand(connection.id, command, parsed.data, tool === "studio_execute_luau" ? 90_000 : 25_000);
          outcome = result.ok
            ? { ok: true, label, data: result.result, detail: "Commande confirmée par le plugin." }
            : { ok: false, isError: true, label, detail: result.error ?? "Commande refusée.", data: { succes: false, erreur: result.error ?? "Commande refusée ou plugin ancien : retélécharge LunaStudio.lua." } };
        }
      } else if (tool === "studio_inserer_script") {
        outcome = await toolStudioInserer(args, connection.id);
      } else if (tool === "studio_inserer_scripts") {
        const parsed = insertScriptsSchema.safeParse(args);
        if (!parsed.success) {
          const detail = parsed.error.issues[0]?.message ?? "Lot de scripts invalide.";
          outcome = { ok: false, isError: true, label: "Insertion groupée refusée", detail, data: { succes: false, erreur: detail } };
        } else {
          const result = await enqueueCommand(connection.id, "insert_scripts", parsed.data, 45_000);
          const inserted = result.ok && result.result && typeof result.result === "object" && "chemins" in result.result && Array.isArray(result.result.chemins) ? result.result.chemins.length : 0;
          outcome = result.ok
            ? { ok: true, label: `${inserted || parsed.data.scripts.length} scripts insérés en un lot`, detail: "Un seul lot Undo a été créé dans Studio.", data: result.result }
            : { ok: false, isError: true, label: "Échec de l’insertion groupée", detail: result.error ?? "Lot refusé par Studio.", data: { succes: false, erreur: result.error ?? "Plugin ancien : retélécharge LunaStudio.lua." } };
        }
      } else if (tool === "studio_playtest") {
        outcome = await toolStudioPlaytest(args, connection.id);
      } else if (tool === "studio_logs") {
        outcome = await toolStudioLogs(args, connection.id);
      } else {
        outcome = await toolStudioArborescence(connection.id);
      }
      break;
    }
    case "creer_fichier_jeu":
      outcome = await toolCreerFichierJeu(args, ctx);
      break;
    case "propose_plan":
      outcome = await toolProposePlan(args, ctx);
      break;
    case "poser_questions":
      outcome = await toolPoserQuestions(args);
      break;
    case "maj_etape":
      outcome = await toolMajEtape(args, ctx);
      break;
    case "terminer_plan":
      outcome = await toolTerminerPlan(args, ctx);
      break;
    default:
      outcome = {
        ok: false,
        label: `Outil inconnu : ${truncate(tool, 40)}`,
        detail: "Cet outil n'existe pas.",
        isError: true,
        data: { succes: false, erreur: `Outil « ${tool} » inconnu. Utilise un outil listé dans tes instructions.` },
      };
    }
  } catch (error) {
    outcome = {
      ok: false,
      isError: true,
      label: "Action Luna interrompue",
      detail: error instanceof Error ? truncate(error.message, 180) : "Erreur inattendue pendant l’outil.",
      data: { succes: false, erreur: "L’action a été interrompue. Vérifie Studio avant de relancer." },
    };
  }

  const activity: MissionActivity = {
    id: activityId,
    tool,
    label: outcome.label,
    detail: outcome.detail,
    status: outcome.isError ? "error" : "ok",
  };
  await finishMissionActivity(activityId, activity);
  return { outcome, activity };
}

/** Connexion plugin vivante pour un utilisateur. */
export async function getAliveForUser(userId: string) {
  const connection = await getActiveConnection(userId);
  if (!connection || !isAlive(connection)) return null;
  return connection;
}

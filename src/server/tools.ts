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
  desktopSupportsBlender,
  desktopSupportsScreenCapture,
  enqueueCommand,
  getActiveConnection,
  getRecentLogs,
  isAlive,
  isDesktopBridgeVersion,
  type StudioCommandType,
} from "@/server/studio-bridge";
import type { ScreenCapture } from "@/lib/types";
import {
  blenderCreateObjectsSchema,
  blenderExecutePythonSchema,
  blenderInspectSchema,
  blenderSceneSchema,
  blenderToolSchema,
  blenderToolsListSchema,
  MUTATING_BLENDER_TOOLS,
} from "@/lib/blender-tool-validation";
import {
  attachGameIcons,
  formatCompactNumber,
  listUserPublicGames,
  resolveRobloxUser,
} from "@/server/roblox-games";
import type { MissionActivity, PlanStep, PlanStepStatus } from "@/lib/types";
import {
  auditPlaceSchema,
  createObjectsSchema,
  executeLuauSchema,
  insertScriptsSchema,
  inspectInstanceSchema,
  multiEditSchema,
  readScriptSchema,
  screenCaptureSchema,
  searchInstancesSchema,
  MUTATING_STUDIO_TOOLS,
} from "@/lib/studio-tool-validation";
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

function truncateList(items: string[], max = 3): string {
  if (items.length === 0) return "";
  const head = items.slice(0, max).join(", ");
  return items.length > max ? `${head} +${items.length - max}` : head;
}

function extractPaths(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === "string") return item;
      if (!item || typeof item !== "object") return "";
      const record = item as { chemin?: unknown; nom?: unknown };
      const chemin = typeof record.chemin === "string" ? record.chemin : "";
      const nom = typeof record.nom === "string" ? record.nom : "";
      if (!chemin) return "";
      return nom ? `${chemin}/${nom}` : chemin;
    })
    .filter(Boolean);
}

function runningLabel(tool: string, args: Record<string, unknown>): string {
  const path = typeof args.chemin === "string" ? args.chemin.trim() : "";
  const nom = typeof args.nom === "string" ? args.nom.trim() : "";
  if (tool === "studio_inserer_scripts") {
    const scripts = Array.isArray(args.scripts) ? args.scripts : [];
    const names = extractPaths(scripts).map((entry) => entry.split("/").pop() ?? entry);
    return `Insertion groupée de ${scripts.length || "plusieurs"} script(s)${names.length ? ` : ${truncateList(names, 4)}` : ""}…`;
  }
  if (tool === "studio_multi_edit") {
    const edits = Array.isArray(args.edits) ? args.edits : [];
    const paths = extractPaths(edits);
    return `Multi-edit de ${edits.length || "plusieurs"} script(s)${paths.length ? ` : ${truncateList(paths, 2)}` : ""}…`;
  }
  if (tool === "studio_inserer_script") {
    return `Insertion du script${nom ? ` « ${truncate(nom, 40)} »` : ""} dans Studio…`;
  }
  if (tool === "studio_lire_script") {
    return path ? `Lecture de ${truncate(path, 70)}…` : "Lecture du script dans Studio…";
  }
  if (tool === "studio_inspecter") {
    return path ? `Inspection de ${truncate(path, 70)}…` : "Inspection de l’instance dans Studio…";
  }
  if (tool === "studio_rechercher") {
    const query = typeof args.requete === "string" ? args.requete.trim() : "";
    const classe = typeof args.classe === "string" ? args.classe.trim() : "";
    const target = query || classe || (typeof args.racine === "string" ? args.racine : "");
    return `Recherche d’instances${target ? ` « ${truncate(target, 50)} »` : ""} dans Studio…`;
  }
  if (tool === "studio_creer_objets") {
    const count = Array.isArray(args.objets) ? args.objets.length : 0;
    const dossier = typeof args.dossier === "string" ? args.dossier.trim() : "";
    return `Création de ${count || "plusieurs"} objet(s) 3D${dossier ? ` dans ${truncate(dossier, 50)}` : ""}…`;
  }
  if (tool === "studio_execute_luau") {
    const description = typeof args.description === "string" ? args.description.trim() : "";
    return description
      ? `Exécution Luau à confirmer : ${truncate(description, 60)}…`
      : "En attente de la confirmation dans Studio…";
  }
  if (tool === "blender_creer_objets") {
    const count = Array.isArray(args.objets) ? args.objets.length : 0;
    const collection = typeof args.collection === "string" ? args.collection.trim() : "";
    return `Création de ${count || "plusieurs"} objet(s) 3D dans Blender${collection ? ` (${truncate(collection, 40)})` : ""}…`;
  }
  if (tool === "blender_inspecter") {
    const nom = typeof args.nom === "string" ? args.nom.trim() : "";
    return nom
      ? `Inspection de « ${truncate(nom, 60)} » dans Blender…`
      : "Inspection d’un objet Blender…";
  }
  if (tool === "blender_outil") {
    const outil = typeof args.outil === "string" ? args.outil.trim() : "";
    return outil
      ? `Outil Blender MCP « ${truncate(outil, 50)} »…`
      : "Appel d’un outil Blender MCP…";
  }
  if (tool === "blender_executer_python") {
    const description = typeof args.description === "string" ? args.description.trim() : "";
    return description
      ? `Exécution Python à confirmer dans Blender : ${truncate(description, 60)}…`
      : "En attente de la confirmation locale dans Blender…";
  }
  if (tool === "creer_fichier_jeu") {
    const titre = typeof args.titre === "string" ? args.titre.trim() : "";
    return titre
      ? `Création du jeu « ${truncate(titre, 50)} » (.rbxlx)…`
      : "Création du fichier de jeu .rbxlx…";
  }
  if (tool === "screen_capture") {
    const cible = typeof args.cible === "string" ? args.cible : "jeu";
    return cible === "studio"
      ? "Capture d'écran de Roblox Studio…"
      : cible === "ecran"
        ? "Capture d'écran de l'écran principal…"
        : "Capture d'écran de la fenêtre de jeu…";
  }
  const labels: Record<string, string> = {
    lister_jeux_roblox: "Recherche des jeux Roblox…",
    studio_statut: "Vérification de la connexion Studio…",
    studio_playtest: "Commande de playtest envoyée à Studio…",
    studio_logs: "Lecture de la console Studio…",
    studio_arborescence: "Lecture de l’arborescence Studio…",
    studio_selection: "Lecture de la sélection Studio…",
    studio_audit: "Audit du lieu ouvert dans Studio…",
    blender_statut: "Vérification de la connexion Blender…",
    blender_scene: "Lecture de la scène Blender…",
    blender_lister_outils: "Lecture des outils MCP Blender…",
    propose_plan: "Création du plan d’action…",
    poser_questions: "Préparation des questions…",
    maj_etape: "Mise à jour du plan…",
    terminer_plan: "Clôture du plan…",
  };
  return labels[tool] ?? `Exécution de ${tool.slice(0, 50)}…`;
}

/** Détail ciblé affiché en direct sous le libellé (chemins, lots, requêtes). */
function runningDetail(tool: string, args: Record<string, unknown>): string | undefined {
  const path = typeof args.chemin === "string" ? args.chemin.trim() : "";
  if (tool === "studio_inserer_scripts") {
    const paths = extractPaths(args.scripts);
    if (paths.length > 0) return truncate(paths.join(" · "), 240);
  }
  if (tool === "studio_multi_edit") {
    const paths = extractPaths(args.edits);
    if (paths.length > 0) return truncate(paths.join(" · "), 240);
  }
  if (tool === "studio_inserer_script") {
    const nom = typeof args.nom === "string" ? args.nom.trim() : "";
    const type = typeof args.type === "string" ? args.type : "Script";
    if (path || nom) return `${path}/${nom} (${type})`.replace(/^\/+/, "");
  }
  if (tool === "studio_creer_objets") {
    const objets = Array.isArray(args.objets) ? args.objets : [];
    const classes = new Map<string, number>();
    for (const objet of objets) {
      if (!objet || typeof objet !== "object") continue;
      const classe =
        typeof (objet as { classe?: unknown }).classe === "string"
          ? (objet as { classe: string }).classe
          : "Part";
      classes.set(classe, (classes.get(classe) ?? 0) + 1);
    }
    const summary = [...classes.entries()]
      .map(([classe, count]) => `${classe}×${count}`)
      .join(", ");
    const dossier = typeof args.dossier === "string" ? args.dossier : "";
    return [dossier, summary].filter(Boolean).join(" · ") || undefined;
  }
  if (tool === "studio_execute_luau") {
    const code = typeof args.code === "string" ? args.code : "";
    const lines = code ? code.split("\n").length : 0;
    return lines > 0
      ? `Code soumis à ta confirmation locale (${lines} ligne${lines > 1 ? "s" : ""})`
      : undefined;
  }
  if (tool === "blender_executer_python") {
    const code = typeof args.code === "string" ? args.code : "";
    const lines = code ? code.split("\n").length : 0;
    return lines > 0
      ? `Code Python soumis à confirmation locale (${lines} ligne${lines > 1 ? "s" : ""})`
      : undefined;
  }
  if (tool === "blender_creer_objets") {
    const objets = Array.isArray(args.objets) ? args.objets : [];
    const types = new Map<string, number>();
    for (const objet of objets) {
      if (!objet || typeof objet !== "object") continue;
      const type =
        typeof (objet as { type?: unknown }).type === "string"
          ? (objet as { type: string }).type
          : "cube";
      types.set(type, (types.get(type) ?? 0) + 1);
    }
    const summary = [...types.entries()].map(([type, count]) => `${type}×${count}`).join(", ");
    const collection = typeof args.collection === "string" ? args.collection : "";
    return [collection, summary].filter(Boolean).join(" · ") || undefined;
  }
  if (tool === "blender_inspecter") {
    const nom = typeof args.nom === "string" ? args.nom.trim() : "";
    return nom || undefined;
  }
  if (tool === "blender_scene") {
    const parts: string[] = [];
    if (typeof args.requete === "string" && args.requete.trim())
      parts.push(`filtre « ${args.requete.trim()} »`);
    if (typeof args.limite === "number") parts.push(`limite ${args.limite}`);
    return parts.length > 0 ? parts.join(" · ") : undefined;
  }
  if (tool === "blender_outil") {
    const outil = typeof args.outil === "string" ? args.outil.trim() : "";
    return outil || undefined;
  }
  if (tool === "studio_rechercher") {
    const parts: string[] = [];
    if (typeof args.requete === "string" && args.requete.trim())
      parts.push(`texte « ${args.requete.trim()} »`);
    if (typeof args.classe === "string" && args.classe.trim())
      parts.push(`classe ${args.classe.trim()}`);
    if (typeof args.service === "string" && args.service.trim())
      parts.push(`service ${args.service.trim()}`);
    if (typeof args.racine === "string" && args.racine.trim())
      parts.push(`racine ${args.racine.trim()}`);
    if (args.scriptsSeulement === true) parts.push("scripts uniquement");
    if (parts.length > 0) return truncate(parts.join(" · "), 240);
  }
  if (tool === "studio_inspecter" && path) return `Lecture des propriétés de ${path}`;
  if (tool === "studio_lire_script" && path) return path;
  if (tool === "studio_logs") {
    const nombre = typeof args.nombre === "number" ? args.nombre : 20;
    return `${Math.min(Math.max(1, nombre), 60)} dernières lignes`;
  }
  if (tool === "studio_playtest") {
    return args.action === "arreter"
      ? "Arrêt du test en cours"
      : "Démarrage du test puis lecture de la console";
  }
  if (tool === "creer_fichier_jeu") {
    const titre = typeof args.titre === "string" ? args.titre.trim() : "";
    const scripts = Array.isArray(args.scripts) ? args.scripts.length : 0;
    const parts = Array.isArray(args.parts) ? args.parts.length : 0;
    return (
      [titre, scripts ? `${scripts} scripts` : "", parts ? `${parts} éléments` : ""]
        .filter(Boolean)
        .join(" · ") || undefined
    );
  }
  if (tool === "screen_capture") {
    const cible = args.cible === "studio" ? "studio" : args.cible === "ecran" ? "écran principal" : "fenêtre de jeu";
    return `Cible : ${cible}`;
  }
  if (tool === "maj_etape") {
    const index = typeof args.index === "number" ? args.index : 0;
    const statut = typeof args.statut === "string" ? args.statut : "";
    if (index > 0) return `Étape ${index} → ${statut}`;
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Outil : lister_jeux_roblox                                          */
/* ------------------------------------------------------------------ */

async function toolListerJeux(args: Record<string, unknown>): Promise<ToolOutcome> {
  const pseudo = typeof args.pseudo === "string" ? args.pseudo.trim() : "";
  if (!pseudo) {
    return {
      ok: false,
      label: "Recherche de jeux Roblox",
      detail: "Pseudo manquant.",
      isError: true,
    };
  }

  const user = await resolveRobloxUser(pseudo);
  if (!user) {
    return {
      ok: true,
      label: `Recherche du compte « ${truncate(pseudo, 30)} »`,
      detail: "Compte introuvable sur Roblox.",
      data: {
        trouve: false,
        message: `Aucun compte Roblox nommé « ${pseudo} ». Vérifie le pseudo exact.`,
      },
    };
  }

  const games = await listUserPublicGames(user.userId, 10);
  await attachGameIcons(games);

  const detail =
    games.length === 0
      ? `${user.displayName} n'a aucun jeu public.`
      : `${games.length} jeu(x) public(s) : ${games
          .slice(0, 4)
          .map((g) => g.name)
          .join(", ")}`;

  return {
    ok: true,
    label: `Jeux de ${user.displayName}`,
    detail,
    data: {
      compte: {
        pseudo: user.username,
        affichage: user.displayName,
        userId: user.userId,
      },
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
/* Outils Roblox Studio (via le pont MCP de Luna Desktop)              */
/* ------------------------------------------------------------------ */

async function toolStudioLogs(
  args: Record<string, unknown>,
  connectionId: string,
): Promise<ToolOutcome> {
  const nombre =
    typeof args.nombre === "number" && args.nombre > 0 ? Math.min(args.nombre, 60) : 20;
  const logs = await getRecentLogs(connectionId, nombre);
  const errors = logs.filter((l) => l.level === "Error");
  const warnings = logs.filter((l) => l.level === "Warning");
  const text = logs
    .map((l) => `[${l.level}] ${l.source ? l.source + " : " : ""}${truncate(l.message, 300)}`)
    .join("\n");
  const summary = `${logs.length} ligne(s)${errors.length ? ` · ${errors.length} erreur(s)` : ""}${warnings.length ? ` · ${warnings.length} avertissement(s)` : ""}`;
  const firstSignal = errors[0] ?? warnings[0];
  return {
    ok: true,
    label: `Lecture de la console Studio (${summary})`,
    detail: firstSignal
      ? `${summary} : ${truncate(firstSignal.message, 140)}`
      : text
        ? summary
        : "Console vide.",
    data: { lignes: logs, texte: text || "(console vide)" },
  };
}

async function toolStudioPlaytest(
  args: Record<string, unknown>,
  connectionId: string,
): Promise<ToolOutcome> {
  const action = args.action === "arreter" ? "arreter" : "demarrer";
  const outcome = await enqueueCommand(
    connectionId,
    action === "arreter" ? "playtest_stop" : "playtest_start",
    {},
    20_000,
  );

  if (!outcome.ok) {
    const detail =
      outcome.error === "timeout"
        ? "Le pont Studio n'a pas répondu (vérifie la connexion dans Luna Desktop)."
        : (outcome.error ?? "Échec inconnu.");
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
    data: {
      succes: true,
      message: result.message ?? "",
      console: logsSuffix.trim() || "(aucune sortie)",
    },
  };
}

async function toolStudioArborescence(connectionId: string): Promise<ToolOutcome> {
  const outcome = await enqueueCommand(connectionId, "get_hierarchy", {}, 20_000);
  if (!outcome.ok) {
    const detail =
      outcome.error === "timeout"
        ? "Le pont Studio n'a pas répondu (vérifie la connexion dans Luna Desktop)."
        : (outcome.error ?? "Échec inconnu.");
    return {
      ok: false,
      label: "Lecture de l'arborescence",
      detail,
      isError: true,
      data: { succes: false },
    };
  }
  const result = (outcome.result ?? {}) as { arbre?: string; lieu?: string };
  const lines = result.arbre
    ? result.arbre.split("\n").filter((line) => line.trim().length > 0).length
    : 0;
  return {
    ok: true,
    label: `Arborescence du lieu ${result.lieu ?? "ouvert"}`,
    detail:
      lines > 0
        ? `${lines} entrée(s) dans l’arborescence · ${result.lieu ?? "lieu ouvert"}`
        : "Arborescence vide.",
    data: { arbre: result.arbre ?? "", lieu: result.lieu ?? null },
  };
}

function pluginFailure(outcome: { error?: string }): string {
  return outcome.error === "timeout"
    ? "Le pont Studio n'a pas répondu (vérifie la connexion dans Luna Desktop)."
    : (outcome.error ?? "Échec inconnu.");
}

async function toolStudioRechercher(
  args: Record<string, unknown>,
  connectionId: string,
): Promise<ToolOutcome> {
  const parsed = searchInstancesSchema.safeParse(args);
  if (!parsed.success) {
    const detail = parsed.error.issues[0]?.message ?? "Recherche invalide.";
    return {
      ok: false,
      isError: true,
      label: "Recherche d’instances refusée",
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const outcome = await enqueueCommand(connectionId, "search_instances", parsed.data, 25_000);
  if (!outcome.ok) {
    const detail = pluginFailure(outcome);
    return {
      ok: false,
      isError: true,
      label: "Recherche d’instances dans Studio",
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const result = (outcome.result ?? {}) as {
    succes?: boolean;
    erreur?: string;
    total?: number;
    tronque?: boolean;
    resultats?: Array<{
      chemin?: string;
      nom?: string;
      classe?: string;
      parent?: string | null;
      enfants?: number;
    }>;
  };
  if (result.succes === false) {
    const detail = result.erreur ?? "Recherche refusée par Studio.";
    return {
      ok: false,
      isError: true,
      label: "Recherche d’instances dans Studio",
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const results = Array.isArray(result.resultats) ? result.resultats.slice(0, 60) : [];
  const detail =
    results.length === 0
      ? "Aucune instance trouvée avec ces critères."
      : `${results.length} résultat(s) : ${results
          .slice(0, 3)
          .map((item) => `${item.nom ?? "?"} [${item.classe ?? "?"}]`)
          .join(", ")}${results.length > 3 ? "…" : ""}`;
  return {
    ok: true,
    label: `Recherche d’instances (${results.length} résultat${results.length > 1 ? "s" : ""})`,
    detail: truncate(detail, 180),
    data: {
      succes: true,
      total: result.total ?? results.length,
      tronque: result.tronque === true,
      resultats: results,
      ...(results.length >= 60
        ? {
            note: "Résultats limités : affine la requête ou utilise racine/service.",
          }
        : {}),
    },
  };
}

async function toolStudioInspecter(
  args: Record<string, unknown>,
  connectionId: string,
): Promise<ToolOutcome> {
  const parsed = inspectInstanceSchema.safeParse(args);
  if (!parsed.success) {
    const detail = parsed.error.issues[0]?.message ?? "Chemin invalide.";
    return {
      ok: false,
      isError: true,
      label: "Inspection Studio refusée",
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const outcome = await enqueueCommand(connectionId, "inspect_instance", parsed.data, 25_000);
  if (!outcome.ok) {
    const detail = pluginFailure(outcome);
    return {
      ok: false,
      isError: true,
      label: "Inspection dans Studio",
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const result = (outcome.result ?? {}) as {
    succes?: boolean;
    erreur?: string;
    instance?: {
      chemin?: string;
      nom?: string;
      classe?: string;
      parent?: string;
      nbEnfants?: number;
      enfants?: string[];
      tags?: string[];
      attributs?: Record<string, unknown>;
      proprietes?: Record<string, unknown>;
    };
  };
  if (result.succes === false || !result.instance) {
    const detail = result.erreur ?? "Instance introuvable.";
    return {
      ok: false,
      isError: true,
      label: "Inspection dans Studio",
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const instance = result.instance;
  const detailParts = [instance.chemin ?? parsed.data.chemin, instance.classe ?? ""];
  if (typeof instance.nbEnfants === "number") detailParts.push(`${instance.nbEnfants} enfant(s)`);
  const detail = truncate(detailParts.filter(Boolean).join(" · "), 180);
  return {
    ok: true,
    label: `Inspection de ${truncate(instance.nom ?? parsed.data.chemin, 60)}`,
    detail,
    data: { succes: true, instance },
  };
}

async function toolStudioAudit(
  args: Record<string, unknown>,
  connectionId: string,
): Promise<ToolOutcome> {
  const parsed = auditPlaceSchema.safeParse(args ?? {});
  if (!parsed.success) {
    const detail = parsed.error.issues[0]?.message ?? "Arguments invalides.";
    return {
      ok: false,
      isError: true,
      label: "Audit du lieu refusé",
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const outcome = await enqueueCommand(connectionId, "audit_place", {}, 30_000);
  if (!outcome.ok) {
    const detail = pluginFailure(outcome);
    return {
      ok: false,
      isError: true,
      label: "Audit du lieu dans Studio",
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const result = (outcome.result ?? {}) as {
    succes?: boolean;
    erreur?: string;
    lieu?: string;
    placeId?: number;
    stats?: Record<string, unknown>;
    classes?: unknown[];
    scripts?: unknown[];
    remotes?: string[];
    avertissements?: string[];
    analyses?: number;
  };
  if (result.succes === false) {
    const detail = result.erreur ?? "Audit refusé par Studio.";
    return {
      ok: false,
      isError: true,
      label: "Audit du lieu dans Studio",
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const stats = result.stats ?? {};
  const warnings = Array.isArray(result.avertissements) ? result.avertissements : [];
  const detail = `${Number(stats.instances ?? 0)} instances · ${Number(stats.scripts ?? 0)} scripts · ${Number(stats.parties ?? 0)} parties · ${warnings.length} alerte(s)`;
  return {
    ok: true,
    label: `Audit du lieu « ${truncate(result.lieu ?? "ouvert", 50)} »`,
    detail,
    data: {
      succes: true,
      lieu: result.lieu ?? null,
      placeId: result.placeId ?? null,
      stats,
      classes: result.classes ?? [],
      scripts: result.scripts ?? [],
      remotes: result.remotes ?? [],
      avertissements: warnings,
      consigne:
        "Ces mesures viennent du lieu réel. Appuie ton diagnostic sur ces chiffres et ces chemins ; ne prétends pas avoir observé autre chose.",
    },
  };
}

const SCRIPT_TYPES = ["Script", "LocalScript", "ModuleScript"] as const;

async function toolStudioInserer(
  args: Record<string, unknown>,
  connectionId: string,
): Promise<ToolOutcome> {
  const chemin = typeof args.chemin === "string" ? args.chemin.trim().replace(/^game[./]/, "") : "";
  const nom = typeof args.nom === "string" ? args.nom.trim().slice(0, 80) : "";
  const type = SCRIPT_TYPES.includes(args.type as never) ? (args.type as string) : "Script";
  const code = typeof args.code === "string" ? args.code : "";
  if (!chemin || !nom || !code.trim()) {
    return {
      ok: false,
      label: "Insertion du script",
      detail: "chemin, nom et code sont obligatoires.",
      isError: true,
      data: {
        succes: false,
        erreur: "Arguments manquants : chemin, nom, code.",
      },
    };
  }
  if (code.length > 150_000) {
    return {
      ok: false,
      label: `Insertion de ${nom}`,
      detail: "Script trop long.",
      isError: true,
      data: {
        succes: false,
        erreur: "Script trop long (150 000 caractères max) : découpe-le en ModuleScripts.",
      },
    };
  }
  const outcome = await enqueueCommand(
    connectionId,
    "insert_script",
    { chemin, nom, type, code },
    25_000,
  );
  if (!outcome.ok) {
    const detail =
      outcome.error === "timeout"
        ? "Le pont Studio n'a pas répondu (vérifie la connexion dans Luna Desktop)."
        : (outcome.error ?? "Échec inconnu.");
    return {
      ok: false,
      label: `Insertion de ${nom}`,
      detail,
      isError: true,
      data: { succes: false, erreur: detail },
    };
  }
  const result = (outcome.result ?? {}) as {
    message?: string;
    chemin?: string;
  };
  return {
    ok: true,
    label: `${type} « ${nom} » inséré dans Studio`,
    detail: `${result.chemin ?? `${chemin}/${nom}`} (${type})`,
    data: { succes: true, ...result },
  };
}

async function toolCreerFichierJeu(
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolOutcome> {
  const parsed = gameExportSpecSchema.safeParse(args);
  if (!parsed.success) {
    const detail = parsed.error.issues[0]?.message ?? "Structure du jeu invalide.";
    return {
      ok: false,
      isError: true,
      label: "Export du jeu refusé",
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const spec = parsed.data;
  const scriptTypes = new Set(spec.scripts.map((script) => script.type));
  const modelNames = new Set(spec.parts.map((part) => part.modele).filter(Boolean));
  const scriptChars = spec.scripts.reduce((total, script) => total + script.code.length, 0);
  const qualityIssues: string[] = [];
  if (spec.scripts.length < 4)
    qualityIssues.push("au moins 4 scripts complets (serveur, client, UI et systèmes)");
  if (spec.parts.length < 40) qualityIssues.push("au moins 40 éléments de scène");
  if (!scriptTypes.has("Script")) qualityIssues.push("un Script serveur autoritaire");
  if (!scriptTypes.has("LocalScript"))
    qualityIssues.push("un LocalScript pour l'interface ou les contrôles");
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
      data: {
        succes: true,
        exportId: game.id,
        fichier: game.fileName,
        scripts: game.scriptCount,
        elements: game.partCount,
        consigne:
          "Le fichier est prêt. Termine par une réponse courte ; le lien de téléchargement sera affiché automatiquement.",
      },
    };
  } catch (error) {
    const detail = error instanceof Error ? truncate(error.message, 180) : "Export impossible.";
    return {
      ok: false,
      isError: true,
      label: "Échec de l’export .rbxlx",
      detail,
      data: { succes: false, erreur: detail },
    };
  }
}

/* ------------------------------------------------------------------ */
/* Outil : screen_capture (capture d'écran locale via Luna Desktop)    */
/* ------------------------------------------------------------------ */

const CAPTURE_MAX_DATA_URL = 3_600_000;

async function toolScreenCapture(
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolOutcome> {
  const label = "Capture d'écran";
  const connection = await getAliveForUser(ctx.userId);
  if (!connection) {
    const detail = "Luna Desktop n'est pas connecté.";
    return {
      ok: false,
      isError: true,
      label,
      detail,
      data: {
        succes: false,
        erreur:
          "La capture d'écran nécessite Luna Desktop connecté sur cette machine. Ouvre Luna Desktop, connecte-toi à Luna puis réessaie.",
      },
    };
  }
  if (
    !isDesktopBridgeVersion(connection.studioVersion) ||
    !desktopSupportsScreenCapture(connection.studioVersion)
  ) {
    const detail = "Mets à jour Luna Desktop (0.4.6 ou plus récent).";
    return {
      ok: false,
      isError: true,
      label,
      detail,
      data: {
        succes: false,
        erreur:
          "Cette connexion Luna Desktop ne prend pas en charge les captures d'écran. Installe Luna Desktop 0.4.6 ou plus récent depuis la page de téléchargement puis reconnecte le pont.",
      },
    };
  }
  const parsed = screenCaptureSchema.safeParse(args ?? {});
  if (!parsed.success) {
    const detail = parsed.error.issues[0]?.message ?? "Cible de capture invalide.";
    return {
      ok: false,
      isError: true,
      label,
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const result = await enqueueCommand(
    connection.id,
    "screen_capture",
    { cible: parsed.data.cible },
    25_000,
  );
  if (!result.ok) {
    const detail =
      result.error === "timeout"
        ? "Luna Desktop n'a pas répondu à temps."
        : (result.error ?? "Échec de la capture d'écran.");
    return {
      ok: false,
      isError: true,
      label,
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const data =
    result.result && typeof result.result === "object"
      ? (result.result as Record<string, unknown>)
      : null;
  if (!data || data.succes === false) {
    const detail =
      typeof data?.erreur === "string" && data.erreur.trim()
        ? data.erreur
        : "Capture d'écran refusée par Luna Desktop.";
    return {
      ok: false,
      isError: true,
      label,
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const mimeType =
    typeof data.mimeType === "string" ? data.mimeType : "image/png";
  const dataUrl =
    typeof data.dataUrl === "string"
      ? data.dataUrl
      : typeof data.image === "string"
        ? data.image
        : "";
  const width =
    typeof data.width === "number" && Number.isFinite(data.width)
      ? Math.round(data.width)
      : 0;
  const height =
    typeof data.height === "number" && Number.isFinite(data.height)
      ? Math.round(data.height)
      : 0;
  const source =
    typeof data.source === "string" && data.source.trim()
      ? data.source.trim().slice(0, 160)
      : parsed.data.cible === "studio"
        ? "Fenêtre Roblox Studio"
        : parsed.data.cible === "ecran"
          ? "Écran principal"
          : "Fenêtre de jeu Roblox";
  if (
    !/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/i.test(dataUrl) ||
    dataUrl.length > CAPTURE_MAX_DATA_URL
  ) {
    const detail = "Image de capture invalide ou trop volumineuse.";
    return {
      ok: false,
      isError: true,
      label,
      detail,
      data: { succes: false, erreur: detail },
    };
  }
  const capture: ScreenCapture = {
    mimeType,
    dataUrl,
    width,
    height,
    source,
    label: `${source} (${width}×${height})`,
  };
  return {
    ok: true,
    label: `Capture d'écran · ${source}`,
    detail: `${width}×${height} — affichée dans le chat`,
    data: {
      succes: true,
      capture,
      consigne:
        "La capture est affichée à l'utilisateur dans sa réponse. Le contenu de l'image n'est pas lisible dans ce résultat texte : décris uniquement ce que les autres mesures confirment, ou demande à l'utilisateur de joindre la capture s'il veut ton avis visuel.",
    },
  };
}

/* ------------------------------------------------------------------ */
/* Outils plan d'action                                                */
/* ------------------------------------------------------------------ */

const STEP_STATUSES: PlanStepStatus[] = ["en_attente", "en_cours", "terminee", "echouee"];

function parseSteps(raw: unknown): PlanStep[] {
  return Array.isArray(raw) ? (raw as PlanStep[]) : [];
}

async function currentAcceptedPlan(conversationId: string, userId: string) {
  const { data } = await supabaseAdmin
    .from("action_plans")
    .select("*")
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)
    .eq("status", "accepted")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data;
}

async function toolProposePlan(
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolOutcome> {
  const titre = typeof args.titre === "string" ? args.titre.trim().slice(0, 120) : "";
  const etapes = Array.isArray(args.etapes)
    ? args.etapes
        .filter((e): e is string => typeof e === "string" && e.trim().length > 0)
        .slice(0, 7)
    : [];

  if (!titre || etapes.length < 2) {
    return {
      ok: false,
      label: "Proposition de plan",
      detail: "Titre ou étapes manquants.",
      isError: true,
      data: {
        succes: false,
        erreur: "propose_plan exige un titre et au moins 2 étapes.",
      },
    };
  }

  const { data: plan, error: planError } = await supabaseAdmin
    .from("action_plans")
    .insert({
      conversation_id: ctx.conversationId,
      user_id: ctx.userId,
      title: titre,
      steps: etapes.map((description) => ({
        description: description.slice(0, 300),
        status: "en_attente",
      })),
      status: "proposed",
    })
    .select("id")
    .single();
  if (planError || !plan) {
    return {
      ok: false,
      label: "Proposition de plan",
      detail: "Enregistrement impossible.",
      isError: true,
      data: { succes: false },
    };
  }

  // Un seul plan proposé actif à la fois : on annule les anciens non traités.
  await supabaseAdmin
    .from("action_plans")
    .update({ status: "cancelled" })
    .eq("conversation_id", ctx.conversationId)
    .eq("status", "proposed")
    .neq("id", plan.id);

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
      data: {
        succes: false,
        erreur: "statut doit être en_cours, terminee ou echouee.",
      },
    };
  }

  const steps = parseSteps(plan.steps);
  if (index < 1 || index > steps.length) {
    return {
      ok: false,
      label: "Mise à jour d'étape",
      detail: `Index ${index} hors limites (${steps.length} étapes).`,
      isError: true,
      data: {
        succes: false,
        erreur: `index doit être entre 1 et ${steps.length}.`,
      },
    };
  }

  steps[index - 1] = {
    ...steps[index - 1],
    status: statut,
    ...(note ? { note } : {}),
  };
  await supabaseAdmin
    .from("action_plans")
    .update({ steps: steps as never, updated_at: new Date().toISOString() })
    .eq("id", plan.id);

  return {
    ok: true,
    label: `Étape ${index}/${steps.length} : ${statut === "terminee" ? "terminée" : statut === "echouee" ? "échouée" : "en cours"}`,
    detail: truncate(steps[index - 1].description, 100),
    data: { succes: true, etape: index, statut, planId: plan.id },
  };
}

async function toolTerminerPlan(
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolOutcome> {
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
  await supabaseAdmin
    .from("action_plans")
    .update({ status: "completed", updated_at: new Date().toISOString() })
    .eq("id", plan.id);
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
/* Garde-fous Blender (Luna Desktop + MCP Blender)                     */
/* ------------------------------------------------------------------ */

const BLENDER_DESKTOP_MISSING =
  "Luna Desktop n'est pas connecté. Ouvre Luna Desktop sur cette machine, connecte-toi à Luna, puis vérifie le panneau Blender (uvx blender-mcp + add-on Blender MCP activé sur le port 9876).";
const BLENDER_UPDATE_REQUIRED =
  "Cette connexion ne prend pas en charge Blender. Mets à jour Luna Desktop vers la version 0.4.3 ou plus récente, puis active l'add-on Blender MCP sur le port 9876.";
const BLENDER_TIMEOUT =
  "Blender n'a pas répondu dans le délai imparti. Vérifie que Blender est ouvert et que l'add-on MCP Blender est activé sur le port 9876.";

async function checkBlenderDesktop(
  userId: string,
): Promise<
  { connection: NonNullable<Awaited<ReturnType<typeof getAliveForUser>>> } | { error: string }
> {
  const connection = await getAliveForUser(userId);
  if (!connection) return { error: BLENDER_DESKTOP_MISSING };
  if (
    !isDesktopBridgeVersion(connection.studioVersion) ||
    !desktopSupportsBlender(connection.studioVersion)
  ) {
    return { error: BLENDER_UPDATE_REQUIRED };
  }
  return { connection };
}

function blenderResultError(result: {
  ok: boolean;
  result?: unknown;
  error?: string;
}): string | null {
  if (!result.ok) {
    return result.error === "timeout"
      ? BLENDER_TIMEOUT
      : (result.error ?? "Commande refusée par le pont Luna Desktop.");
  }
  if (result.result && typeof result.result === "object") {
    const data = result.result as { succes?: unknown; erreur?: unknown };
    if (data.succes === false) {
      return typeof data.erreur === "string" && data.erreur.trim()
        ? data.erreur
        : "Blender a refusé la commande.";
    }
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Répartiteur principal                                               */
/* ------------------------------------------------------------------ */

/**
 * Réalise l'outil demandé. Les outils studio_* vérifient d'abord la connexion
 * vivante du pont Studio pour produire des erreurs claires.
 */
export async function executeMissionTool(
  tool: string,
  args: Record<string, unknown>,
  ctx: ToolContext,
): Promise<{ outcome: ToolOutcome; activity: MissionActivity }> {
  let outcome: ToolOutcome;

  const requiresAcceptedPlan =
    MUTATING_STUDIO_TOOLS.has(tool) ||
    MUTATING_BLENDER_TOOLS.has(tool) ||
    tool === "creer_fichier_jeu";
  if (requiresAcceptedPlan && !(await currentAcceptedPlan(ctx.conversationId, ctx.userId))) {
    const rejected: ToolOutcome = {
      ok: false,
      isError: true,
      label: "Autorisation requise",
      detail: "Accepte d'abord le plan de Luna.",
      data: {
        succes: false,
        erreur:
          "Aucun plan accepté pour cette conversation et cet utilisateur. Propose un plan et attends son acceptation.",
      },
    };
    return {
      outcome: rejected,
      activity: {
        id: crypto.randomUUID(),
        tool,
        label: rejected.label,
        detail: rejected.detail,
        status: "error",
      },
    };
  }

  const activityId = await startMissionActivity(
    ctx,
    tool,
    runningLabel(tool, args),
    runningDetail(tool, args),
  );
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
            detail: "Studio non connecté.",
            data: {
              connecte: false,
              message:
                "Le pont Roblox Studio n'est pas connecté. Explique à l'utilisateur comment le connecter dans Luna Desktop : bouton « Roblox Studio » dans le chat → ouvrir Luna Desktop et vérifier le panneau Studio.",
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
            label:
              tool === "studio_playtest"
                ? "Playtest"
                : tool === "studio_logs"
                  ? "Console Studio"
                  : "Arborescence",
            detail: "Pont Roblox Studio non connecté.",
            data: {
              succes: false,
              erreur:
                "Le pont Roblox Studio n'est pas connecté. L'utilisateur doit ouvrir Luna Desktop et connecter Studio (panneau Studio ou bouton « Roblox Studio » dans le chat).",
            },
            isError: true,
          };
        } else if (
          [
            "studio_lire_script",
            "studio_selection",
            "studio_multi_edit",
            "studio_execute_luau",
            "studio_creer_objets",
          ].includes(tool)
        ) {
          const schema =
            tool === "studio_multi_edit"
              ? multiEditSchema
              : tool === "studio_execute_luau"
                ? executeLuauSchema
                : tool === "studio_creer_objets"
                  ? createObjectsSchema
                  : readScriptSchema;
          const parsed =
            tool === "studio_selection"
              ? { success: true as const, data: {} }
              : schema.safeParse(args);
          if (!parsed.success) {
            outcome = {
              ok: false,
              isError: true,
              label: "Commande Studio invalide",
              detail: parsed.error.issues[0]?.message ?? "Arguments invalides.",
              data: {
                succes: false,
                erreur: "Arguments invalides : utilise les chemins exacts et le format documenté.",
              },
            };
          } else {
            const command =
              tool === "studio_multi_edit"
                ? "multi_edit"
                : tool === "studio_execute_luau"
                  ? "execute_luau"
                  : tool === "studio_creer_objets"
                    ? "create_objects"
                    : tool === "studio_selection"
                      ? "get_selection"
                      : "read_script";
            const label =
              tool === "studio_multi_edit"
                ? "Multi-edit Studio"
                : tool === "studio_execute_luau"
                  ? "Exécution Luau confirmée dans Studio"
                  : tool === "studio_creer_objets"
                    ? "Création d’objets 3D"
                    : tool === "studio_selection"
                      ? "Sélection Studio"
                      : "Lecture du script Studio";
            const parsedData = parsed.data as Record<string, unknown>;
            const result = await enqueueCommand(
              connection.id,
              command,
              parsedData,
              tool === "studio_execute_luau" ? 90_000 : 25_000,
            );
            if (!result.ok) {
              outcome = {
                ok: false,
                isError: true,
                label,
                detail: result.error ?? "Commande refusée.",
                data: {
                  succes: false,
                  erreur:
                    result.error ??
                    "Commande refusée : vérifie la connexion Studio dans Luna Desktop.",
                },
              };
            } else {
              const data =
                result.result && typeof result.result === "object"
                  ? (result.result as Record<string, unknown>)
                  : null;
              const paths = extractPaths(data?.chemins);
              let detail = "Commande confirmée par Studio.";
              if (tool === "studio_multi_edit") {
                detail =
                  paths.length > 0
                    ? `Scripts modifiés : ${truncate(paths.join(" · "), 200)}`
                    : "Multi-edit confirmé par Studio.";
              } else if (tool === "studio_creer_objets") {
                const created = paths.length > 0 ? paths : extractPaths(parsedData.objets);
                detail = `${created.length} objet(s) créé(s)${created.length > 0 ? ` : ${truncate(created.slice(0, 4).join(", "), 160)}` : ""}`;
              } else if (tool === "studio_lire_script") {
                const code = typeof data?.code === "string" ? data.code : "";
                const lines = code ? code.split("\n").length : 0;
                detail = `${String(parsedData.chemin ?? "")} · ${lines} ligne(s)`;
              } else if (tool === "studio_selection") {
                const selection = Array.isArray(data?.selection) ? data.selection : [];
                const selectionPaths = selection
                  .map((item) =>
                    item &&
                    typeof item === "object" &&
                    typeof (item as { chemin?: unknown }).chemin === "string"
                      ? (item as { chemin: string }).chemin
                      : "",
                  )
                  .filter(Boolean);
                detail =
                  selectionPaths.length > 0
                    ? `${selectionPaths.length} objet(s) sélectionné(s) : ${truncate(selectionPaths.join(", "), 180)}`
                    : "Aucun objet sélectionné dans Studio.";
              } else if (tool === "studio_execute_luau") {
                const message = typeof data?.message === "string" ? data.message : "";
                detail = message || "Luau exécuté après confirmation locale.";
              }
              outcome = { ok: true, label, data: result.result, detail };
            }
          }
        } else if (tool === "studio_inserer_script") {
          outcome = await toolStudioInserer(args, connection.id);
        } else if (tool === "studio_inserer_scripts") {
          const parsed = insertScriptsSchema.safeParse(args);
          if (!parsed.success) {
            const detail = parsed.error.issues[0]?.message ?? "Lot de scripts invalide.";
            outcome = {
              ok: false,
              isError: true,
              label: "Insertion groupée refusée",
              detail,
              data: { succes: false, erreur: detail },
            };
          } else {
            const result = await enqueueCommand(
              connection.id,
              "insert_scripts",
              parsed.data,
              45_000,
            );
            const insertedPaths =
              result.ok &&
              result.result &&
              typeof result.result === "object" &&
              "chemins" in result.result &&
              Array.isArray(result.result.chemins)
                ? (result.result.chemins as unknown[]).map(String)
                : [];
            const inserted = insertedPaths.length;
            outcome = result.ok
              ? {
                  ok: true,
                  label: `${inserted || parsed.data.scripts.length} scripts insérés en un lot`,
                  detail:
                    insertedPaths.length > 0
                      ? truncate(insertedPaths.join(" · "), 220)
                      : "Un seul lot Undo a été créé dans Studio.",
                  data: result.result,
                }
              : {
                  ok: false,
                  isError: true,
                  label: "Échec de l’insertion groupée",
                  detail: result.error ?? "Lot refusé par Studio.",
                  data: {
                    succes: false,
                    erreur: result.error ?? "Connexion Studio indisponible : vérifie Luna Desktop.",
                  },
                };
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
      case "studio_rechercher":
      case "studio_inspecter":
      case "studio_audit": {
        const connection = await getAliveForUser(ctx.userId);
        if (!connection) {
          outcome = {
            ok: false,
            isError: true,
            label:
              tool === "studio_rechercher"
                ? "Recherche dans Studio"
                : tool === "studio_inspecter"
                  ? "Inspection Studio"
                  : "Audit du lieu",
            detail: "Pont Roblox Studio non connecté.",
            data: {
              succes: false,
              erreur:
                "Le pont Roblox Studio n'est pas connecté. L'utilisateur doit ouvrir Luna Desktop et connecter Studio (panneau Studio ou bouton « Roblox Studio » dans le chat).",
            },
          };
        } else if (tool === "studio_rechercher") {
          outcome = await toolStudioRechercher(args, connection.id);
        } else if (tool === "studio_inspecter") {
          outcome = await toolStudioInspecter(args, connection.id);
        } else {
          outcome = await toolStudioAudit(args, connection.id);
        }
        break;
      }
      case "blender_statut": {
        const guard = await checkBlenderDesktop(ctx.userId);
        if ("error" in guard) {
          outcome = {
            ok: true,
            label: "Vérification de Blender",
            detail: truncate(guard.error, 180),
            data: { connecte: false, supporte: false, message: guard.error },
          };
          break;
        }
        const result = await enqueueCommand(guard.connection.id, "blender_statut", {}, 25_000);
        const error = blenderResultError(result);
        const data =
          result.result && typeof result.result === "object"
            ? (result.result as Record<string, unknown>)
            : null;
        if (error || !data) {
          outcome = {
            ok: false,
            isError: true,
            label: "Vérification de Blender",
            detail: truncate(error ?? "Réponse invalide du pont Luna Desktop.", 180),
            data: {
              succes: false,
              connecte: false,
              erreur: error ?? "Réponse invalide.",
            },
          };
        } else if (data.connecte !== true) {
          outcome = {
            ok: true,
            label: "Vérification de Blender",
            detail: "Serveur MCP joignable, Blender non connecté.",
            data: {
              ...data,
              connecte: false,
              message:
                "Le serveur MCP Blender répond mais Blender n'est pas joignable. Ouvre Blender et active l'add-on MCP Blender sur le port 9876.",
            },
          };
        } else {
          outcome = {
            ok: true,
            label: "Vérification de Blender",
            detail: `Blender connecté — ${String(data.serveur ?? "MCP Blender")}`,
            data: { ...data, connecte: true },
          };
        }
        break;
      }
      case "blender_scene":
      case "blender_inspecter":
      case "blender_lister_outils":
      case "blender_creer_objets":
      case "blender_outil":
      case "blender_executer_python": {
        const labels: Record<string, string> = {
          blender_scene: "Scène Blender lue",
          blender_inspecter: "Objet Blender inspecté",
          blender_lister_outils: "Outils MCP Blender",
          blender_creer_objets: "Objets 3D créés dans Blender",
          blender_outil: "Outil Blender exécuté",
          blender_executer_python: "Python exécuté dans Blender",
        };
        const label = labels[tool] ?? "Commande Blender";
        const guard = await checkBlenderDesktop(ctx.userId);
        if ("error" in guard) {
          outcome = {
            ok: false,
            isError: true,
            label,
            detail: truncate(guard.error, 180),
            data: { succes: false, erreur: guard.error },
          };
          break;
        }
        let command: StudioCommandType | null = null;
        let payload: Record<string, unknown> | null = null;
        let timeoutMs = 25_000;
        let invalid: string | null = null;
        if (tool === "blender_scene") {
          const parsed = blenderSceneSchema.safeParse(args);
          if (parsed.success) {
            command = "blender_scene";
            payload = parsed.data as Record<string, unknown>;
          } else invalid = parsed.error.issues[0]?.message ?? "Arguments invalides.";
        } else if (tool === "blender_inspecter") {
          const parsed = blenderInspectSchema.safeParse(args);
          if (parsed.success) {
            command = "blender_inspecter";
            payload = parsed.data as Record<string, unknown>;
          } else invalid = parsed.error.issues[0]?.message ?? "Nom d'objet Blender invalide.";
        } else if (tool === "blender_lister_outils") {
          const parsed = blenderToolsListSchema.safeParse(args);
          if (parsed.success) {
            command = "blender_lister_outils";
            payload = {};
          } else invalid = parsed.error.issues[0]?.message ?? "Arguments invalides.";
        } else if (tool === "blender_creer_objets") {
          const parsed = blenderCreateObjectsSchema.safeParse(args);
          if (parsed.success) {
            command = "blender_creer_objets";
            payload = parsed.data as Record<string, unknown>;
            timeoutMs = 45_000;
          } else invalid = parsed.error.issues[0]?.message ?? "Objets Blender invalides.";
        } else if (tool === "blender_outil") {
          const parsed = blenderToolSchema.safeParse(args);
          if (parsed.success) {
            command = "blender_outil";
            payload = {
              outil: parsed.data.outil,
              arguments: parsed.data.arguments ?? {},
            };
            timeoutMs = 60_000;
          } else invalid = parsed.error.issues[0]?.message ?? "Outil Blender invalide.";
        } else {
          const parsed = blenderExecutePythonSchema.safeParse(args);
          if (parsed.success) {
            command = "blender_executer_python";
            payload = parsed.data as Record<string, unknown>;
            timeoutMs = 120_000;
          } else invalid = parsed.error.issues[0]?.message ?? "Code Python Blender invalide.";
        }
        if (invalid || !command || !payload) {
          outcome = {
            ok: false,
            isError: true,
            label: `${label} — arguments invalides`,
            detail: invalid ?? "Arguments invalides.",
            data: { succes: false, erreur: invalid ?? "Arguments invalides." },
          };
          break;
        }
        const result = await enqueueCommand(guard.connection.id, command, payload, timeoutMs);
        const error = blenderResultError(result);
        const data =
          result.result && typeof result.result === "object"
            ? (result.result as Record<string, unknown>)
            : null;
        if (error || !data) {
          outcome = {
            ok: false,
            isError: true,
            label,
            detail: truncate(error ?? "Réponse invalide du pont Luna Desktop.", 180),
            data: { succes: false, erreur: error ?? "Réponse invalide." },
          };
        } else {
          let detail =
            typeof data.message === "string" && data.message.trim()
              ? data.message.trim()
              : "Commande confirmée par Blender.";
          if (tool === "blender_inspecter") {
            detail = `Objet « ${String(payload.nom ?? "")} »`;
          } else if (tool === "blender_lister_outils") {
            const count = Array.isArray(data.outils)
              ? data.outils.length
              : Number(data.nombre ?? 0);
            detail = `${count} outil${count === 1 ? "" : "s"} MCP Blender`;
          } else if (tool === "blender_creer_objets") {
            const created = Array.isArray(data.crees) ? data.crees.map(String) : [];
            detail =
              created.length > 0
                ? `${created.length} objet${created.length === 1 ? "" : "s"} créé${created.length === 1 ? "" : "s"} : ${truncate(created.slice(0, 6).join(", "), 160)}`
                : "Objets créés dans Blender.";
          } else if (tool === "blender_scene") {
            const count = Array.isArray(data.objets) ? data.objets.length : 0;
            detail =
              count > 0
                ? `${count} objet${count === 1 ? "" : "s"} listé${count === 1 ? "" : "s"}`
                : "Scène Blender lue.";
          }
          outcome = { ok: true, label, detail, data };
        }
        break;
      }
      case "screen_capture":
        outcome = await toolScreenCapture(args, ctx);
        break;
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
          data: {
            succes: false,
            erreur: `Outil « ${tool} » inconnu. Utilise un outil listé dans tes instructions.`,
          },
        };
    }
  } catch (error) {
    outcome = {
      ok: false,
      isError: true,
      label: "Action Luna interrompue",
      detail:
        error instanceof Error
          ? truncate(error.message, 180)
          : "Erreur inattendue pendant l’outil.",
      data: {
        succes: false,
        erreur: "L’action a été interrompue. Vérifie Studio avant de relancer.",
      },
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

/** Connexion Studio vivante pour un utilisateur. */
export async function getAliveForUser(userId: string) {
  const connection = await getActiveConnection(userId);
  if (!connection || !isAlive(connection)) return null;
  return connection;
}

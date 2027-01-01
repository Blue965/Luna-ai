/**
 * Pont Roblox Studio — côté serveur.
 *
 * Roblox Studio n'est pas accessible directement depuis le web : l'utilisateur
 * pont MCP local de Luna Desktop vers Roblox Studio sonde ce serveur
 * (polling HTTPS simple, aucun port local ouvert) et exécute les commandes
 * reçues : playtest, arborescence du jeu, sortie console…
 *
 * Sécurité :
 * - Chaque compte possède UN code de jumelage (6 caractères) régénérable.
 * - Le pont s'authentifie avec ce code ; un compte ne voit que ses connexions.
 * - Les commandes sont en file d'attente : le pont les récupère, les exécute
 *   et renvoie le résultat (modèle "pull", aucun appel entrant vers la machine
 *   de l'utilisateur — compatible avec tous les réseaux).
 */
import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";
import type { StudioLogView } from "@/lib/types";

/** Une connexion est considérée vivante si un heartbeat est plus récent que ça. */
export const ALIVE_WINDOW_MS = 30_000;

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function randomIndex(max: number): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % max;
}

export function generatePairingCode(): string {
  let code = "";
  for (let i = 0; i < 6; i++) code += CODE_ALPHABET[randomIndex(CODE_ALPHABET.length)];
  return code;
}

function generateConnectionToken(): string {
  const buf = new Uint8Array(24);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface StudioConnectionRecord {
  id: string;
  userId: string;
  pairingCode: string;
  placeName: string | null;
  placeId: number | null;
  studioVersion: string | null;
  lastSeenAt: Date | null;
  active: boolean;
}

type Row = {
  id: string;
  user_id: string;
  pairing_code: string;
  place_name: string | null;
  place_id: number | null;
  studio_version: string | null;
  last_seen_at: string | null;
  active: boolean;
};
const toRecord = (r: Row): StudioConnectionRecord => ({
  id: r.id,
  userId: r.user_id,
  pairingCode: r.pairing_code,
  placeName: r.place_name,
  placeId: r.place_id === null ? null : Number(r.place_id),
  studioVersion: r.studio_version,
  lastSeenAt: r.last_seen_at ? new Date(r.last_seen_at) : null,
  active: r.active,
});

export async function createConnection(userId: string): Promise<StudioConnectionRecord> {
  await supabaseAdmin.from("studio_connections").update({ active: false }).eq("user_id", userId);
  for (let attempt = 0; attempt < 6; attempt++) {
    const { data, error } = await supabaseAdmin
      .from("studio_connections")
      .insert({
        user_id: userId,
        pairing_code: generatePairingCode(),
        token: generateConnectionToken(),
      })
      .select("*")
      .single();
    if (!error && data) return toRecord(data as Row);
  }
  throw new Error("Impossible de créer un code de jumelage.");
}

export async function getActiveConnection(userId: string): Promise<StudioConnectionRecord | null> {
  const { data } = await supabaseAdmin
    .from("studio_connections")
    .select("*")
    .eq("user_id", userId)
    .eq("active", true)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ? toRecord(data as Row) : null;
}

export async function getConnectionByPairingCode(
  pairingCode: string,
): Promise<StudioConnectionRecord | null> {
  const { data } = await supabaseAdmin
    .from("studio_connections")
    .select("*")
    .eq("pairing_code", pairingCode.toUpperCase())
    .maybeSingle();
  if (!data || !data.active) return null;
  return toRecord(data as Row);
}

export async function heartbeat(
  id: string,
  info: { placeName: string | null; placeId: number | null; studioVersion: string | null },
) {
  await supabaseAdmin
    .from("studio_connections")
    .update({
      last_seen_at: new Date().toISOString(),
      place_name: info.placeName,
      place_id: info.placeId,
      studio_version: info.studioVersion,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
}

export async function deactivateConnections(userId: string) {
  await supabaseAdmin
    .from("studio_connections")
    .update({ active: false })
    .eq("user_id", userId)
    .eq("active", true);
}

export function isAlive(connection: { lastSeenAt: Date | null }): boolean {
  if (!connection.lastSeenAt) return false;
  return Date.now() - connection.lastSeenAt.getTime() < ALIVE_WINDOW_MS;
}

export type StudioCommandType =
  | "playtest_start"
  | "playtest_stop"
  | "get_info"
  | "get_hierarchy"
  | "search_instances"
  | "inspect_instance"
  | "audit_place"
  | "insert_script"
  | "insert_scripts"
  | "read_script"
  | "get_selection"
  | "multi_edit"
  | "execute_luau"
  | "blender_statut"
  | "blender_scene"
  | "blender_inspecter"
  | "blender_lister_outils"
  | "blender_creer_objets"
  | "blender_outil"
  | "blender_executer_python"
  | "screen_capture";

/**
 * Luna Desktop 0.4.6+ annonce le moteur « Capture » : il sait prendre une
 * capture d'écran locale (fenêtre de jeu Roblox, Studio ou écran principal).
 */
export function desktopSupportsScreenCapture(
  studioVersion: string | null | undefined,
): boolean {
  return /\bCapture\b/.test(studioVersion ?? "");
}

/**
 * Le pont desktop encode les moteurs MCP disponibles dans `studioVersion`,
 * par exemple `LunaDesktop 0.4.3 (MCP) Studio Blender`. Les anciennes versions
 * et l'ancien plugin Lua n'annoncent pas Blender.
 */
export function desktopSupportsBlender(studioVersion: string | null | undefined): boolean {
  return /\bBlender\b/.test(studioVersion ?? "");
}

export function isDesktopBridgeVersion(studioVersion: string | null | undefined): boolean {
  return (studioVersion ?? "").includes("LunaDesktop");
}

export interface CommandResult {
  ok: boolean;
  result?: unknown;
  error?: string;
}

export async function enqueueCommand(
  connectionId: string,
  type: StudioCommandType,
  payload: Record<string, unknown> = {},
  timeoutMs = 20_000,
): Promise<CommandResult> {
  const deadline = Date.now() + timeoutMs;
  const { data: command, error } = await supabaseAdmin
    .from("studio_commands")
    .insert({
      connection_id: connectionId,
      type,
      payload: { ...payload, expiresAt: Math.floor(deadline / 1000) } as never,
    })
    .select("id")
    .single();
  if (error || !command) return { ok: false, error: "Commande non enregistrée." };
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 350));
    const { data: fresh } = await supabaseAdmin
      .from("studio_commands")
      .select("status,result")
      .eq("id", command.id)
      .maybeSingle();
    if (!fresh) return { ok: false, error: "Commande perdue." };
    if (fresh.status === "pending") continue;
    const result = fresh.result as Record<string, unknown> | null;
    return {
      ok: fresh.status === "done",
      result: result ?? undefined,
      error:
        fresh.status === "error"
          ? String(result?.erreur ?? "Le pont local a signalé une erreur.")
          : undefined,
    };
  }
  // Commande non récupérée : on l'annule pour qu'elle ne s'exécute pas plus tard par surprise.
  await supabaseAdmin
    .from("studio_commands")
    .update({ status: "error", result: { erreur: "timeout" } })
    .eq("id", command.id)
    .eq("status", "pending");
  return { ok: false, error: "timeout" };
}

export async function pendingCommands(connectionId: string) {
  const { data } = await supabaseAdmin
    .from("studio_commands")
    .select("id,type,payload")
    .eq("connection_id", connectionId)
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(5);
  return data ?? [];
}

export async function completeCommand(
  connectionId: string,
  commandId: string,
  ok: boolean,
  result: Record<string, unknown>,
) {
  const { data } = await supabaseAdmin
    .from("studio_commands")
    .update({
      status: ok ? "done" : "error",
      result: result as never,
      completed_at: new Date().toISOString(),
    })
    .eq("id", commandId)
    .eq("connection_id", connectionId)
    .select("id");
  return (data ?? []).length > 0;
}

export async function pushLogs(
  connectionId: string,
  logs: Array<{ level?: string; source?: string; message: string }>,
): Promise<number> {
  const clean = logs
    .filter((l) => typeof l.message === "string" && l.message.trim().length > 0)
    .slice(0, 60)
    .map((l) => ({
      connection_id: connectionId,
      level: typeof l.level === "string" ? l.level.slice(0, 20) : "Info",
      source: typeof l.source === "string" ? l.source.slice(0, 120) : null,
      message: l.message.slice(0, 2000),
    }));
  if (clean.length === 0) return 0;
  await supabaseAdmin.from("studio_logs").insert(clean);
  return clean.length;
}

export async function getRecentLogs(connectionId: string, take = 25): Promise<StudioLogView[]> {
  const { data } = await supabaseAdmin
    .from("studio_logs")
    .select("*")
    .eq("connection_id", connectionId)
    .order("created_at", { ascending: false })
    .limit(Math.min(Math.max(take, 1), 100));
  return (data ?? [])
    .reverse()
    .map((l) => ({
      id: l.id,
      level: l.level,
      source: l.source,
      message: l.message,
      createdAt: l.created_at,
    }));
}

export async function pruneOldLogs(): Promise<void> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  await supabaseAdmin.from("studio_logs").delete().lt("created_at", cutoff);
  await supabaseAdmin.from("studio_commands").delete().lt("created_at", cutoff);
  await supabaseAdmin.from("mission_activities").delete().lt("created_at", cutoff);
}

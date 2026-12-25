import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";
import type { MissionActivity } from "@/lib/types";

interface ActivityContext {
  userId: string;
  conversationId: string;
}

/** Persiste le début d'un outil avant son exécution pour le polling du chat. */
export async function startMissionActivity(
  ctx: ActivityContext,
  tool: string,
  label: string,
  detail?: string,
): Promise<string> {
  const fallbackId = `act-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const { data, error } = await supabaseAdmin.from("mission_activities").insert({
    conversation_id: ctx.conversationId,
    user_id: ctx.userId,
    tool: tool.slice(0, 80),
    label: label.slice(0, 180),
    detail: detail?.slice(0, 600) ?? null,
    status: "running",
  }).select("id").single();
    return error || !data ? fallbackId : data.id;
  } catch {
    return fallbackId;
  }
}

/** Une panne de télémétrie ne doit jamais faire échouer l'outil Roblox. */
export async function finishMissionActivity(id: string, activity: MissionActivity): Promise<void> {
  if (!id.startsWith("act-")) {
    try {
      await supabaseAdmin.from("mission_activities").update({
      label: activity.label.slice(0, 180),
      detail: activity.detail?.slice(0, 600) ?? null,
      status: activity.status,
      updated_at: new Date().toISOString(),
      }).eq("id", id);
    } catch { /* Progress reporting must not retry a successful mutation. */ }
  }
}

export async function listMissionActivities(
  conversationId: string,
  userId: string,
  since?: string,
): Promise<MissionActivity[]> {
  let query = supabaseAdmin.from("mission_activities").select("*")
    .eq("conversation_id", conversationId).eq("user_id", userId)
    .order("created_at", { ascending: false }).limit(30);
  if (since) query = query.gte("created_at", since);
  const { data } = await query;
  return (data ?? []).reverse().map((row) => ({
    id: row.id,
    tool: row.tool,
    label: row.label,
    detail: row.detail ?? undefined,
    status: row.status === "error" ? "error" : row.status === "ok" ? "ok" : "running",
    createdAt: row.created_at,
  }));
}

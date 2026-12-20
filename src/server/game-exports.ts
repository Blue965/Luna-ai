import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";
import { buildRbxlx, gameExportSpecSchema, gameFileName, type GameExportSpec } from "@/lib/game-export";
import type { GameExportView } from "@/lib/types";

interface ExportContext {
  userId: string;
  conversationId: string;
}

function toView(row: { id: string; title: string; file_name: string; script_count: number; part_count: number; created_at: string }): GameExportView {
  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    scriptCount: row.script_count,
    partCount: row.part_count,
    createdAt: row.created_at,
  };
}

export async function createGameExport(ctx: ExportContext, input: unknown): Promise<GameExportView> {
  const spec: GameExportSpec = gameExportSpecSchema.parse(input);
  const content = buildRbxlx(spec);
  const fileName = gameFileName(spec.titre);
  const { data, error } = await supabaseAdmin.from("game_exports").insert({
    conversation_id: ctx.conversationId,
    user_id: ctx.userId,
    title: spec.titre,
    file_name: fileName,
    content,
    script_count: spec.scripts.length,
    part_count: spec.parts.length + (spec.baseplate ? 1 : 0) + (spec.spawn ? 1 : 0),
  }).select("id,title,file_name,script_count,part_count,created_at").single();
  if (error || !data) throw new Error("Impossible d’enregistrer le fichier de jeu.");
  return toView(data);
}

export async function conversationGameExports(conversationId: string): Promise<GameExportView[]> {
  const { data } = await supabaseAdmin.from("game_exports")
    .select("id,title,file_name,script_count,part_count,created_at")
    .eq("conversation_id", conversationId).order("created_at", { ascending: true });
  return (data ?? []).map(toView);
}

export async function appendNewGameMarkers(conversationId: string, reply: string, since: Date): Promise<string> {
  const { data } = await supabaseAdmin.from("game_exports").select("id")
    .eq("conversation_id", conversationId).gte("created_at", since.toISOString()).order("created_at", { ascending: true });
  if (!data?.length) return reply;
  return `${reply}\n\n${data.map((game) => `[[GAME:${game.id}]]`).join("\n\n")}`;
}

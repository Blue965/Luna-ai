/**
 * Helpers partagés des routes /api/ai/mission : sérialisation des plans,
 * chargement d'historique propre (marqueurs de plan retirés pour le modèle).
 */
import { sqlDb as supabaseAdmin } from "@/integrations/neon/query-adapter";
import type { AiMessage } from "@/server/provider";
import type { ActionPlanView, PlanStatus, PlanStep } from "@/lib/types";
import { stripMissionMarkers } from "@/lib/mission-questions";

const PLAN_MARKER_REGEX = /\[\[(?:PLAN|GAME):[a-z0-9-]+\]\]/gi;

/** Sérialise un ActionPlan Prisma en vue client (steps JSON décodés). */
export function planToView(plan: {
  id: string;
  conversation_id: string;
  title: string;
  steps: unknown;
  status: string;
  created_at: string;
  updated_at: string;
}): ActionPlanView {
  const steps: PlanStep[] = Array.isArray(plan.steps) ? (plan.steps as PlanStep[]) : [];
  return {
    id: plan.id,
    conversationId: plan.conversation_id,
    title: plan.title,
    steps,
    status: plan.status as PlanStatus,
    createdAt: plan.created_at,
    updatedAt: plan.updated_at,
  };
}

export async function conversationPlans(conversationId: string): Promise<ActionPlanView[]> {
  const { data } = await supabaseAdmin.from("action_plans").select("*")
    .eq("conversation_id", conversationId).order("created_at", { ascending: true });
  return (data ?? []).map(planToView);
}

/**
 * Historique de conversation prêt pour le modèle : marqueurs [[PLAN:…]] retirés
 * (le modèle n'a pas besoin des marqueurs, les plans vivent dans les outils).
 */
export function cleanHistory(messages: Array<{ role: string; content: string }>): AiMessage[] {
  return messages
    .slice()
    .reverse() // (ils sont souvent chargés desc) → ordre chronologique
    .map((m) => ({
      role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content: stripMissionMarkers(m.content).trim(),
    }))
    .filter((m) => m.content.length > 0);
}

export function stripPlanMarkers(content: string): string {
  return content.replace(PLAN_MARKER_REGEX, "").trim();
}

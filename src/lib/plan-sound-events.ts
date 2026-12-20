import type { ActionPlanView, PlanStepStatus } from "@/lib/types";

export type StepSound = "start" | "success" | "error";
export function changedStepSounds(previous: Record<string, ActionPlanView>, incoming: ActionPlanView[]): StepSound[] {
  const sounds: StepSound[] = [];
  const statusSound: Partial<Record<PlanStepStatus, StepSound>> = { en_cours: "start", terminee: "success", echouee: "error" };
  for (const plan of incoming) {
    const prior = previous[plan.id];
    if (!prior) continue; // History/new plans are silent.
    plan.steps.forEach((step, index) => {
      const old = prior.steps[index];
      const sound = statusSound[step.status];
      if (old && old.status !== step.status && sound) sounds.push(sound);
    });
  }
  return sounds;
}
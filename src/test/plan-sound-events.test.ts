import { describe, expect, it } from "vitest";
import { changedStepSounds } from "@/lib/plan-sound-events";
import type { ActionPlanView, PlanStepStatus } from "@/lib/types";

const plan = (status: PlanStepStatus): ActionPlanView => ({ id: "plan", conversationId: "chat", title: "Build", status: "accepted", steps: [{ description: "Build", status }], createdAt: "2026-12-02", updatedAt: "2026-12-02" });
describe("Step sounds", () => {
  it("does not replay history or unchanged polls", () => {
    expect(changedStepSounds({}, [plan("terminee")])).toEqual([]);
    expect(changedStepSounds({ plan: plan("terminee") }, [plan("terminee")])).toEqual([]);
  });
  it.each([["en_cours", "start"], ["terminee", "success"], ["echouee", "error"]] as const)("signals %s once", (status, sound) => {
    expect(changedStepSounds({ plan: plan("en_attente") }, [plan(status)])).toEqual([sound]);
  });
});
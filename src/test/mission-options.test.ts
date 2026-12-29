import { describe, expect, it } from "vitest";
import { missionSchema, missionPlanActionSchema } from "@/lib/validation";
import { needsPlanProposal, reasoningEffort } from "@/lib/mission-options";

describe("Thinking mode", () => {
  it("keeps normal chat at low effort by default", () => {
    expect(missionSchema.parse({ message: "Bonjour Luna" }).thinkingMode).toBe("standard");
    expect(reasoningEffort("standard")).toBe("low");
  });
  it("accepts medium effort for both chat and plan actions", () => {
    expect(reasoningEffort(missionSchema.parse({ message: "Analyse ce jeu", thinkingMode: "balanced" }).thinkingMode)).toBe("medium");
    expect(missionPlanActionSchema.shape.thinkingMode.parse("balanced")).toBe("balanced");
  });
  it("uses high effort when Thinking is enabled", () => {
    expect(reasoningEffort(missionSchema.parse({ message: "Crée une boutique", thinkingMode: "thinking" }).thinkingMode)).toBe("high");
  });
  it("carries Thinking into accepted plan execution", () => {
    expect(missionPlanActionSchema.parse({ conversationId: "de73bba8-3c73-4cf7-b7cc-5cd7528cd550", planId: "3c835c0a-112f-493a-9b2b-a1854a0dbb11", action: "accept", thinkingMode: "thinking" }).thinkingMode).toBe("thinking");
  });
  it("rejects invalid reasoning modes", () => {
    expect(missionSchema.safeParse({ message: "Bonjour", thinkingMode: "unlimited" }).success).toBe(false);
  });
  it("requires a proposal for a new game but never reproposes a server-accepted plan", () => {
    expect(needsPlanProposal("Crée un jeu en .rbxlx", false)).toBe(true);
    expect(needsPlanProposal("Plan accepté : crée les scripts", true)).toBe(false);
    expect(needsPlanProposal("Plan accepté : crée les scripts", false)).toBe(true);
  });
});
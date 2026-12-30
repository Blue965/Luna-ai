import { describe, expect, it, vi } from "vitest";
import { missionLocalStart, missionLocalStep } from "@/server/handlers";

const conversationId = "00000000-0000-4000-8000-000000000001";
const planId = "00000000-0000-4000-8000-000000000002";
let meta: Record<string, unknown> = {};

vi.mock("@clerk/tanstack-react-start/server", () => ({ clerkClient: vi.fn() }));
vi.mock("@/server/auth", () => ({
  getAuthenticatedUser: async () => ({
    user: { id: "user", preferences: { builtinModel: "chatgpt/test" } },
  }),
}));
vi.mock("@/integrations/neon/query-adapter", () => ({
  sqlDb: {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: table === "action_plans"
              ? { id: planId, conversation_id: conversationId, user_id: "user", status: "proposed" }
              : { id: conversationId, user_id: "user", meta },
          }),
          order: () => ({ limit: async () => ({ data: [] }) }),
        }),
      }),
      insert: async () => ({}),
      update: (values: { meta?: Record<string, unknown> }) => ({
        eq: async () => {
          if (values.meta) meta = values.meta;
          return { error: null };
        },
      }),
    }),
  },
}));
vi.mock("@/server/credits", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/server/credits")>(),
  consumeCredits: async () => ({ ok: true, credits: { remaining: 42 } }),
  refundCredits: vi.fn(),
}));
vi.mock("@/server/mission-agent", () => ({
  prepareMissionTurn: async () => ({ systemPrompt: "Test", messages: [] }),
  advanceMissionTurn: async () => ({ done: false, newActivity: [] }),
}));

function post(body: unknown) {
  return new Request("https://luna.test/", { method: "POST", body: JSON.stringify(body) });
}

describe("chat local avec abonnement ChatGPT", () => {
  it.each([
    { kind: "message", message: "Bonjour Luna" },
    { kind: "plan", planId, action: "accept" },
  ])("conserve les crédits et la conversation du tour $kind", async (input) => {
    meta = {};
    const start = await missionLocalStart(post({ ...input, conversationId }));
    expect(start.status).toBe(200);
    expect(start.headers.get("X-Luna-Credits-Remaining")).toBe("42");
    const { turnId } = await start.json();
    const next = await missionLocalStep(post({ conversationId, turnId, content: "outil" }));
    expect(await next.json()).toMatchObject({ type: "continue", conversationId, turnId });
  });
});

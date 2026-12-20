import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ accepted: false, enqueue: vi.fn(), filters: [] as Array<[string, unknown]> }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {
  from: () => {
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => { mocks.filters.push([column, value]); return query; },
      order: () => query,
      limit: () => query,
      maybeSingle: async () => ({ data: mocks.accepted ? { id: "accepted-plan" } : null }),
    };
    return query;
  },
} }));
vi.mock("@/server/studio-bridge", () => ({
  enqueueCommand: mocks.enqueue,
  getActiveConnection: async () => ({ id: "connection" }),
  isAlive: () => true,
  getRecentLogs: async () => [],
}));
vi.mock("@/server/roblox-games", () => ({ attachGameIcons: vi.fn(), formatCompactNumber: vi.fn(), listUserPublicGames: vi.fn(), resolveRobloxUser: vi.fn() }));
vi.mock("@/server/mission-activities", () => ({ startMissionActivity: vi.fn(async () => "activity-id"), finishMissionActivity: vi.fn(async () => undefined) }));
import { executeMissionTool } from "@/server/tools";

describe("Studio mutation authorization", () => {
  beforeEach(() => { mocks.accepted = false; mocks.filters = []; mocks.enqueue.mockReset(); });
  it.each(["studio_inserer_script", "studio_inserer_scripts", "studio_multi_edit", "studio_execute_luau", "creer_fichier_jeu"])("blocks %s without an owned accepted plan", async (tool) => {
    const result = await executeMissionTool(tool, {}, { userId: "owner", conversationId: "chat" });
    expect(result.outcome.ok).toBe(false);
    expect(mocks.enqueue).not.toHaveBeenCalled();
    expect(mocks.filters).toContainEqual(["user_id", "owner"]);
    expect(mocks.filters).toContainEqual(["conversation_id", "chat"]);
    expect(mocks.filters).toContainEqual(["status", "accepted"]);
  });
  it("queues one validated script batch after plan acceptance", async () => {
    mocks.accepted = true;
    mocks.enqueue.mockResolvedValue({ ok: true, result: { succes: true, chemins: ["ServerScriptService.Main"] } });
    const scripts = [{ chemin: "ServerScriptService", nom: "Main", type: "Script", code: "print('ok')" }];
    const result = await executeMissionTool("studio_inserer_scripts", { scripts }, { userId: "owner", conversationId: "chat" });
    expect(mocks.enqueue).toHaveBeenCalledWith("connection", "insert_scripts", { scripts }, 45_000);
    expect(result.outcome.ok).toBe(true);
  });
  it("queues validated Luau for local confirmation only after plan acceptance", async () => {
    mocks.accepted = true;
    mocks.enqueue.mockResolvedValue({ ok: false, error: "Local confirmation refused" });
    const result = await executeMissionTool("studio_execute_luau", { code: "return 4", description: "Calcul sans modification" }, { userId: "owner", conversationId: "chat" });
    expect(mocks.enqueue).toHaveBeenCalledWith("connection", "execute_luau", { code: "return 4", description: "Calcul sans modification" }, 90_000);
    expect(result.outcome.ok).toBe(false);
  });
});
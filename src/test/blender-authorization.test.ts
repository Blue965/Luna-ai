import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  accepted: false,
  enqueue: vi.fn(),
  connection: null as null | { id: string; studioVersion: string | null; placeName: string | null; placeId: number | null; lastSeenAt: Date | null },
}));

vi.mock("@/integrations/neon/query-adapter", () => ({
  sqlDb: {
    from: () => {
      const query = {
        select: () => query,
        eq: () => query,
        order: () => query,
        limit: () => query,
        maybeSingle: async () => ({ data: mocks.accepted ? { id: "accepted-plan" } : null }),
      };
      return query;
    },
  },
}));

vi.mock("@/server/studio-bridge", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/studio-bridge")>();
  return {
    ...actual,
    enqueueCommand: mocks.enqueue,
    getActiveConnection: async () => mocks.connection,
    isAlive: (connection: { lastSeenAt: Date | null }) =>
      Boolean(connection.lastSeenAt && Date.now() - connection.lastSeenAt.getTime() < 30_000),
    getRecentLogs: async () => [],
  };
});

vi.mock("@/server/roblox-games", () => ({
  attachGameIcons: vi.fn(),
  formatCompactNumber: vi.fn(),
  listUserPublicGames: vi.fn(),
  resolveRobloxUser: vi.fn(),
}));
vi.mock("@/server/mission-activities", () => ({
  startMissionActivity: vi.fn(async () => "activity-id"),
  finishMissionActivity: vi.fn(async () => undefined),
}));

import { executeMissionTool } from "@/server/tools";

const desktopBlender = {
  id: "connection",
  studioVersion: "LunaDesktop 0.4.2 (MCP) Blender",
  placeName: "Blender (blender-mcp)",
  placeId: null,
  lastSeenAt: new Date(),
};

describe("Blender tool authorization", () => {
  beforeEach(() => {
    mocks.accepted = false;
    mocks.enqueue.mockReset();
    mocks.connection = desktopBlender;
  });

  it.each(["blender_creer_objets", "blender_outil", "blender_executer_python"])(
    "blocks %s without an owned accepted plan",
    async (tool) => {
      const result = await executeMissionTool(
        tool,
        { code: "x = 1", description: "Test", outils: "get_scene_info" },
        { userId: "owner", conversationId: "chat" },
      );
      expect(result.outcome.ok).toBe(false);
      expect(result.outcome.detail).toContain("plan");
      expect(mocks.enqueue).not.toHaveBeenCalled();
    },
  );

  it("queues a validated 3D object batch only after plan acceptance", async () => {
    mocks.accepted = true;
    mocks.enqueue.mockResolvedValue({
      ok: true,
      result: { succes: true, crees: ["Tour"], nombre: 1, collection: "LunaBuild" },
    });
    const args = {
      collection: "LunaBuild",
      objets: [{ nom: "Tour", type: "cylinder", position: [0, 0, 3], dimensions: [2, 2, 6] }],
    };
    const result = await executeMissionTool("blender_creer_objets", args, {
      userId: "owner",
      conversationId: "chat",
    });
    expect(mocks.enqueue).toHaveBeenCalledWith(
      "connection",
      "blender_creer_objets",
      expect.objectContaining({ collection: "LunaBuild" }),
      45_000,
    );
    expect(result.outcome.ok).toBe(true);
    expect(result.outcome.detail).toContain("Tour");
  });

  it("queues Python for local confirmation only after plan acceptance", async () => {
    mocks.accepted = true;
    mocks.enqueue.mockResolvedValue({ ok: true, result: { succes: false, erreur: "Confirmation refusée" } });
    const args = { code: "result = {'ok': True}", description: "Calcul sans modification" };
    const result = await executeMissionTool("blender_executer_python", args, {
      userId: "owner",
      conversationId: "chat",
    });
    expect(mocks.enqueue).toHaveBeenCalledWith("connection", "blender_executer_python", args, 120_000);
    expect(result.outcome.ok).toBe(false);
    expect(result.outcome.detail).toContain("Confirmation refusée");
  });

  it("fails fast when desktop or Blender support is missing", async () => {
    mocks.accepted = true;
    mocks.connection = null;
    const missing = await executeMissionTool("blender_scene", {}, {
      userId: "owner",
      conversationId: "chat",
    });
    expect(missing.outcome.ok).toBe(false);
    expect(missing.outcome.detail).toContain("Luna Desktop");
    expect(mocks.enqueue).not.toHaveBeenCalled();

    mocks.connection = {
      id: "legacy",
      studioVersion: "LunaDesktop 0.4.0 (MCP)",
      placeName: "Lieu",
      placeId: 1,
      lastSeenAt: new Date(),
    };
    const legacy = await executeMissionTool("blender_scene", {}, {
      userId: "owner",
      conversationId: "chat",
    });
    expect(legacy.outcome.ok).toBe(false);
    expect(legacy.outcome.detail).toContain("0.4.2");
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });

  it("reports a reachable server whose Blender add-on is disconnected", async () => {
    mocks.accepted = true;
    mocks.enqueue.mockResolvedValue({
      ok: false,
      error: "timeout",
      result: { succes: true, pont: true, connecte: false, erreur: "port 9876 fermé" },
    });
    const result = await executeMissionTool("blender_statut", {}, {
      userId: "owner",
      conversationId: "chat",
    });
    expect(mocks.enqueue).toHaveBeenCalledWith("connection", "blender_statut", {}, 25_000);
    expect(result.outcome.ok).toBe(false);
    expect(result.outcome.detail).toContain("n'a pas répondu");
  });

  it("surfaces the real Blender readiness without an error", async () => {
    mocks.enqueue.mockResolvedValue({
      ok: true,
      result: {
        succes: true,
        pont: true,
        connecte: false,
        serveur: "blender-mcp",
        outils: 25,
        erreur: "add-on inactif",
      },
    });
    const result = await executeMissionTool("blender_statut", {}, {
      userId: "owner",
      conversationId: "chat",
    });
    expect(result.outcome.ok).toBe(true);
    expect(result.outcome.detail).toContain("non connecté");
    expect(result.outcome.data).toMatchObject({ connecte: false, serveur: "blender-mcp" });
  });

  it("rejects forbidden generic tools before sending anything to the desktop", async () => {
    mocks.accepted = true;
    const result = await executeMissionTool(
      "blender_outil",
      { outil: "execute_blender_code", arguments: { code: "import bpy" } },
      { userId: "owner", conversationId: "chat" },
    );
    expect(result.outcome.ok).toBe(false);
    expect(result.outcome.detail).toContain("execute_blender_code");
    expect(mocks.enqueue).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  probeBlender: vi.fn(),
  callBlenderTool: vi.fn(),
  callStudioTool: vi.fn(),
}));

vi.mock("@/lib/desktop-bridge", () => ({
  probeBlender: mocks.probeBlender,
  callBlenderTool: mocks.callBlenderTool,
  callStudioTool: mocks.callStudioTool,
  normalizeDesktopError: (error: unknown) =>
    error instanceof Error ? error.message : String(error),
}));

import { DesktopStudioBridge } from "@/lib/desktop-studio-bridge";

const snapshot = {
  connected: true,
  readOnly: true,
  serverName: "blender-mcp",
  serverVersion: "1.30.0",
  protocolVersion: "2025-06-18",
  launcherPath: "uvx blender-mcp",
  tools: [
    {
      name: "execute_blender_code",
      title: null,
      description: null,
      readOnly: false,
      destructive: true,
      parameters: [{ name: "code", required: true }],
    },
    {
      name: "get_scene_info",
      title: null,
      description: null,
      readOnly: true,
      destructive: false,
      parameters: [],
    },
  ],
};

type Command = { id: string; type: string; payload?: Record<string, unknown> };
type Outcome = { ok: boolean; result?: Record<string, unknown>; error?: string };

function future(): number {
  return Math.floor(Date.now() / 1_000) + 60;
}

function makeBridge() {
  const bridge = new DesktopStudioBridge();
  (bridge as unknown as { running: boolean }).running = true;
  return bridge as unknown as {
    running: boolean;
    subscribe: DesktopStudioBridge["subscribe"];
    runCommand: (command: Command) => Promise<Outcome>;
    getState: DesktopStudioBridge["getState"];
    approveReview: DesktopStudioBridge["approveReview"];
    refuseReview: DesktopStudioBridge["refuseReview"];
  };
}

describe("Blender desktop bridge decision flow", () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.probeBlender.mockReset();
    mocks.callBlenderTool.mockReset();
    mocks.callStudioTool.mockReset();
    mocks.probeBlender.mockResolvedValue(snapshot);
  });

  it("generates and runs the validated object script via execute_blender_code", async () => {
    const bridge = makeBridge();
    mocks.callBlenderTool.mockResolvedValue({
      text: '{"succes": true, "crees": ["Tour"], "nombre": 1}',
      isError: false,
      structured: null,
    });
    const outcome = await bridge.runCommand({
      id: "blender-create-1",
      type: "blender_creer_objets",
      payload: {
        collection: "LunaBuild",
        objets: [{ nom: "Tour", type: "cylinder", position: [0, 0, 3], dimensions: [2, 2, 6] }],
        expiresAt: future(),
      },
    });
    expect(mocks.callBlenderTool).toHaveBeenCalledWith(
      "execute_blender_code",
      { code: expect.stringContaining("json.loads") },
      35_000,
    );
    expect(outcome.result).toMatchObject({ succes: true, crees: ["Tour"] });
  });

  it("refuses execute_blender_code through blender_outil without contacting Blender", async () => {
    const bridge = makeBridge();
    const outcome = await bridge.runCommand({
      id: "blender-tool-1",
      type: "blender_outil",
      payload: { outil: "execute_blender_code", arguments: { code: "import bpy" }, expiresAt: future() },
    });
    expect(outcome.result?.succes).toBe(false);
    expect(String(outcome.result?.erreur)).toContain("blender_executer_python");
    expect(mocks.callBlenderTool).not.toHaveBeenCalled();
  });

  it("executes Python only after local approval and never twice", async () => {
    const bridge = makeBridge();
    let reviewed: { commandId: string; language: string; code: string } | null = null;
    bridge.subscribe((state) => {
      if (state.review && !reviewed) {
        reviewed = {
          commandId: state.review.commandId,
          language: state.review.language,
          code: state.review.code,
        };
        queueMicrotask(() => bridge.approveReview(state.review!.commandId));
      }
    });
    mocks.callBlenderTool.mockResolvedValue({
      text: '{"succes": true, "resultat": "ok"}',
      isError: false,
      structured: null,
    });
    const command: Command = {
      id: "blender-python-1",
      type: "blender_executer_python",
      payload: {
        code: "import bpy\nresult = {'name': bpy.context.scene.name}",
        description: "Lire le nom de la scène",
        expiresAt: future(),
      },
    };
    const outcome = await bridge.runCommand(command);
    expect(reviewed).toMatchObject({
      commandId: "blender-python-1",
      language: "python",
      code: command.payload!.code,
    });
    expect(mocks.callBlenderTool).toHaveBeenCalledTimes(1);
    expect(mocks.callBlenderTool).toHaveBeenCalledWith(
      "execute_blender_code",
      { code: command.payload!.code },
      45_000,
    );
    expect(outcome.result?.succes).toBe(true);

    const replay = await bridge.runCommand(command);
    expect(replay.result?.succes).toBe(false);
    expect(String(replay.result?.erreur)).toContain("deja tentee");
    expect(mocks.callBlenderTool).toHaveBeenCalledTimes(1);
  });

  it("executes nothing when local confirmation is refused", async () => {
    const bridge = makeBridge();
    bridge.subscribe((state) => {
      if (state.review) {
        queueMicrotask(() => bridge.refuseReview(state.review!.commandId));
      }
    });
    const outcome = await bridge.runCommand({
      id: "blender-python-refused",
      type: "blender_executer_python",
      payload: { code: "import bpy", description: "Test refusé", expiresAt: future() },
    });
    expect(outcome.result?.succes).toBe(false);
    expect(mocks.callBlenderTool).not.toHaveBeenCalled();
    expect(localStorage.getItem("luna.desktop.blenderReceipts.v1")).toBeNull();
  });

  it("reports a disconnected Blender without throwing", async () => {
    const bridge = makeBridge();
    mocks.probeBlender.mockRejectedValue(new Error("uvx introuvable"));
    const outcome = await bridge.runCommand({
      id: "blender-scene-1",
      type: "blender_scene",
      payload: { expiresAt: future() },
    });
    expect(outcome.result?.succes).toBe(false);
    expect(String(outcome.result?.erreur)).toContain("uvx introuvable");
    expect(mocks.callBlenderTool).not.toHaveBeenCalled();
  });

  it("checks add-on readiness with a live read-only probe", async () => {
    const bridge = makeBridge();
    mocks.callBlenderTool.mockResolvedValue({
      text: "Scene: Scene, 2 objects",
      isError: false,
      structured: null,
    });
    const outcome = await bridge.runCommand({
      id: "blender-status-1",
      type: "blender_statut",
      payload: { expiresAt: future() },
    });
    expect(mocks.callBlenderTool).toHaveBeenCalledWith("get_scene_info", { limit: 1 }, 15_000);
    expect(outcome.result).toMatchObject({ succes: true, pont: true, connecte: true });
  });
});

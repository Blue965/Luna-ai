import { describe, expect, it } from "vitest";
import {
  BLENDER_OBJECT_TYPES,
  MUTATING_BLENDER_TOOLS,
  blenderCreateObjectsSchema,
  blenderExecutePythonSchema,
  blenderInspectSchema,
  blenderSceneSchema,
  blenderToolSchema,
} from "@/lib/blender-tool-validation";
import { isForbiddenBlenderMcpTool } from "@/lib/blender-rules";
import {
  buildBlenderInspectScript,
  buildBlenderObjectsScript,
  buildBlenderSceneScript,
  findBlenderTool,
  formatDesktopVersion,
  interpretBlenderExecution,
} from "@/lib/desktop-studio-bridge";
import {
  desktopSupportsBlender,
  isDesktopBridgeVersion,
} from "@/server/studio-bridge";

describe("Blender tool validation", () => {
  it("requires an accepted plan for every Blender mutation", () => {
    expect([...MUTATING_BLENDER_TOOLS].sort()).toEqual([
      "blender_creer_objets",
      "blender_executer_python",
      "blender_outil",
    ]);
    for (const readOnly of [
      "blender_statut",
      "blender_scene",
      "blender_inspecter",
      "blender_lister_outils",
    ]) {
      expect(MUTATING_BLENDER_TOOLS.has(readOnly)).toBe(false);
    }
  });

  it("forbids direct code execution through the generic MCP tool", () => {
    expect(isForbiddenBlenderMcpTool("execute_blender_code")).toBe(true);
    expect(isForbiddenBlenderMcpTool("Execute_Blender_Code_For_CLI")).toBe(true);
    expect(isForbiddenBlenderMcpTool(" get_scene_info ")).toBe(false);
    expect(blenderToolSchema.safeParse({ outil: "execute_blender_code", arguments: {} }).success).toBe(false);
    expect(blenderToolSchema.safeParse({ outil: "execute_blender_code_for_cli" }).success).toBe(false);
    expect(blenderToolSchema.safeParse({ outil: "render_viewport_to_path", arguments: { path: "render.png" } }).success).toBe(true);
  });

  it("bounds generic tool arguments", () => {
    const huge = { outil: "search_api_docs", arguments: { query: "x".repeat(21000) } };
    expect(blenderToolSchema.safeParse(huge).success).toBe(false);
  });

  it("validates object batches and rejects injection or duplicates", () => {
    const valid = blenderCreateObjectsSchema.safeParse({
      collection: "LunaBuild",
      objets: [
        { nom: "Tour", type: "cylinder", position: [0, 0, 3], dimensions: [2, 2, 6], couleur: [120, 90, 180] },
        { nom: "Soleil", type: "sun_light", rotation: [35, 0, 20], energie: 4 },
        { nom: "Camera", type: "camera", position: [8, -8, 5], focale: 50 },
      ],
    });
    expect(valid.success).toBe(true);
    expect(BLENDER_OBJECT_TYPES).toContain("monkey");
    expect(
      blenderCreateObjectsSchema.safeParse({
        objets: [{ nom: "Tour\nimport os", type: "cube" }],
      }).success,
    ).toBe(false);
    expect(
      blenderCreateObjectsSchema.safeParse({
        collection: "../evil",
        objets: [{ nom: "Cube", type: "cube" }],
      }).success,
    ).toBe(false);
    expect(
      blenderCreateObjectsSchema.safeParse({
        objets: [
          { nom: "Cube", type: "cube" },
          { nom: "cube", type: "sphere" },
        ],
      }).success,
    ).toBe(false);
    expect(
      blenderCreateObjectsSchema.safeParse({
        objets: [{ nom: "Cube", type: "teapot" }],
      }).success,
    ).toBe(false);
    expect(
      blenderCreateObjectsSchema.safeParse({
        objets: Array.from({ length: 81 }, (_, index) => ({ nom: `Cube ${index}`, type: "cube" })),
      }).success,
    ).toBe(false);
  });

  it("validates Python review, inspection and scene arguments", () => {
    expect(
      blenderExecutePythonSchema.safeParse({ code: "import bpy", description: "Créer un cube" }).success,
    ).toBe(true);
    expect(blenderExecutePythonSchema.safeParse({ code: " ", description: "Créer" }).success).toBe(false);
    expect(blenderExecutePythonSchema.safeParse({ code: "x=1", description: "ok", extra: 1 }).success).toBe(false);
    expect(blenderInspectSchema.safeParse({ nom: "Tour" }).success).toBe(true);
    expect(blenderInspectSchema.safeParse({ nom: "Tour\u0000" }).success).toBe(false);
    expect(blenderSceneSchema.safeParse({}).success).toBe(true);
    expect(blenderSceneSchema.safeParse({ requete: "Tour", limite: 20 }).success).toBe(true);
    expect(blenderSceneSchema.safeParse({ limite: 0 }).success).toBe(false);
  });
});

describe("Blender bridge helpers", () => {
  it("encodes the available engines in the desktop version string", () => {
    expect(formatDesktopVersion(true, true)).toBe("LunaDesktop 0.4.3 (MCP) Studio Blender Capture");
    expect(formatDesktopVersion(false, true)).toBe("LunaDesktop 0.4.3 (MCP) Blender Capture");
    expect(desktopSupportsBlender(formatDesktopVersion(true, false))).toBe(false);
    expect(desktopSupportsBlender(formatDesktopVersion(false, true))).toBe(true);
    expect(isDesktopBridgeVersion("LunaStudio 1.2")).toBe(false);
    expect(isDesktopBridgeVersion(formatDesktopVersion(true, false))).toBe(true);
  });

  it("selects a real MCP tool from the probed snapshot", () => {
    const snapshot = {
      tools: [
        { name: "get_scene_info", title: null, description: null, readOnly: true, destructive: false, parameters: [] },
        { name: "get_objects_summary", title: null, description: null, readOnly: true, destructive: false, parameters: [] },
      ],
    };
    expect(findBlenderTool(snapshot, ["get_scene_info", "get_objects_summary"])).toBe("get_scene_info");
    expect(findBlenderTool(snapshot, ["execute_blender_code"])).toBeNull();
    expect(findBlenderTool(null, ["get_scene_info"])).toBeNull();
  });

  it("embeds validated payloads as escaped JSON, never raw code", () => {
    const payload = {
      collection: "LunaBuild",
      objets: [{ nom: 'Tour "spéciale" \\ fin', type: "cube" }],
    };
    const script = buildBlenderObjectsScript(payload);
    const match = script.match(/data = json\.loads\((".*")\)\n/);
    expect(match).not.toBeNull();
    const encoded = JSON.parse(match![1]) as string;
    expect(JSON.parse(encoded)).toEqual(payload);
    expect(script).toContain("LUNA_BLENDER_RESULT:");
    expect(script).toContain("bpy.ops.object.mode_set(mode=\"OBJECT\")");
  });

  it("generates safe inspection and scene scripts", () => {
    const inspect = buildBlenderInspectScript('Nom "quoted"');
    expect(inspect).toContain("bpy.data.objects.get(nom)");
    expect(inspect).toContain("LUNA_BLENDER_RESULT:");
    const scene = buildBlenderSceneScript({ requete: "Tour", limite: 10 });
    expect(scene).toContain("limit = max(1, min(200");
    expect(scene).toContain("LUNA_BLENDER_RESULT:");
  });

  it("interprets structured, nested and textual Blender results", () => {
    const created = interpretBlenderExecution({
      text: '{"succes": true, "crees": ["Tour"]}',
      isError: false,
    });
    expect(created.ok).toBe(true);
    expect(created.data?.crees).toEqual(["Tour"]);

    const marker = interpretBlenderExecution({
      text: "",
      isError: false,
      structured: {
        result: 'log\nLUNA_BLENDER_RESULT:{"succes":false,"erreur":"introuvable"}\nfin',
      },
    });
    expect(marker.ok).toBe(false);
    expect(marker.error).toBe("introuvable");

    const transport = interpretBlenderExecution({
      text: "",
      isError: false,
      structured: { status: "error", message: "Blender non connecté", stderr: "refused" },
    });
    expect(transport.ok).toBe(false);
    expect(transport.error).toContain("Blender non connecté");
    expect(transport.error).toContain("refused");

    expect(interpretBlenderExecution({ text: "", isError: false, structured: { executed: false } }).ok).toBe(false);
    expect(interpretBlenderExecution({ text: "Error executing code: boom", isError: false }).ok).toBe(false);
    expect(interpretBlenderExecution({ text: "OK", isError: false }).ok).toBe(true);
    expect(interpretBlenderExecution({ text: "", isError: true }).ok).toBe(false);
  });
});

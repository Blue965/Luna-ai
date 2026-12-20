import { describe, expect, it } from "vitest";
import { createObjectsSchema, exactReplacement, executeLuauSchema, insertScriptsSchema, multiEditSchema, MUTATING_STUDIO_TOOLS, studioPathSchema } from "@/lib/studio-tool-validation";

describe("Studio extra commands", () => {
  it("requires plan authorization for insertion, multi-edit and Luau execution", () => {
    for (const tool of ["studio_inserer_script", "studio_inserer_scripts", "studio_multi_edit", "studio_execute_luau", "studio_creer_objets"]) expect(MUTATING_STUDIO_TOOLS.has(tool)).toBe(true);
    expect(MUTATING_STUDIO_TOOLS.has("studio_lire_script")).toBe(false);
  });
  it("accepts Studio service paths but not parent traversal", () => {
    expect(studioPathSchema.safeParse("ServerScriptService/Systemes/Boutique").success).toBe(true);
    expect(studioPathSchema.safeParse("Workspace/../Secret").success).toBe(false);
    expect(studioPathSchema.safeParse("HttpService/Secret").success).toBe(false);
  });
  it("applies an exact unambiguous replacement", () => {
    expect(exactReplacement("local price = 10\nreturn price", "price = 10", "price = 20")).toBe("local price = 20\nreturn price");
  });
  it("refuses stale or ambiguous replacements", () => {
    expect(exactReplacement("price = 20", "price = 10", "price = 30")).toBeNull();
    expect(exactReplacement("foo foo", "foo", "bar")).toBeNull();
  });
  it("bounds batches and rejects duplicate scripts", () => {
    const edit = { chemin: "ServerScriptService/Main", ancien: "foo", nouveau: "bar" };
    expect(multiEditSchema.safeParse({ edits: [edit] }).success).toBe(true);
    expect(multiEditSchema.safeParse({ edits: [edit, edit] }).success).toBe(false);
    expect(multiEditSchema.safeParse({ edits: Array.from({ length: 11 }, (_, i) => ({ ...edit, chemin: `ServerScriptService/Main${i}` })) }).success).toBe(false);
  });
  it("accepts up to eight unique complete scripts in one insertion batch", () => {
    const script = { chemin: "ServerScriptService/Systemes", nom: "Main", type: "Script", code: "print('ok')" };
    expect(insertScriptsSchema.safeParse({ scripts: [script] }).success).toBe(true);
    expect(insertScriptsSchema.safeParse({ scripts: Array.from({ length: 8 }, (_, i) => ({ ...script, nom: `Main${i}` })) }).success).toBe(true);
    expect(insertScriptsSchema.safeParse({ scripts: Array.from({ length: 9 }, (_, i) => ({ ...script, nom: `Main${i}` })) }).success).toBe(false);
    expect(insertScriptsSchema.safeParse({ scripts: [script, script] }).success).toBe(false);
  });
  it("caps each inserted script and the total batch size", () => {
    const script = { chemin: "ServerScriptService", nom: "Main", type: "ModuleScript", code: "return true" };
    expect(insertScriptsSchema.safeParse({ scripts: [{ ...script, code: "x".repeat(150001) }] }).success).toBe(false);
    expect(insertScriptsSchema.safeParse({ scripts: [1, 2, 3].map((i) => ({ ...script, nom: `Main${i}`, code: "x".repeat(150000) })) }).success).toBe(false);
  });
  it("requires a description and caps executable code", () => {
    expect(executeLuauSchema.safeParse({ code: "return 2 + 2", description: "Calcul sans modification" }).success).toBe(true);
    expect(executeLuauSchema.safeParse({ code: "x".repeat(20001), description: "Trop long" }).success).toBe(false);
    expect(executeLuauSchema.safeParse({ code: "return 4" }).success).toBe(false);
  });
  it("accepts procedural 3D objects and VFX but rejects invalid paths", () => {
    const objects = {
      dossier: "Workspace/LunaBuild",
      objets: [
        { nom: "Tour", modele: "Chateau", classe: "Part", position: [0, 10, 0], taille: [8, 20, 8], rotation: [0, 45, 0], couleur: [120, 90, 180], forme: "Block", materiau: "SmoothPlastic", ancre: true },
        { nom: "Impact", parent: "Workspace/LunaBuild/Chateau/Tour", classe: "ParticleEmitter", couleur: [160, 90, 255], rate: 45, lifetime: 0.8, speed: 10, spreadAngle: 30 },
      ],
    };
    expect(createObjectsSchema.safeParse(objects).success).toBe(true);
    expect(createObjectsSchema.safeParse({ ...objects, dossier: "HttpService/Secret" }).success).toBe(false);
  });
});
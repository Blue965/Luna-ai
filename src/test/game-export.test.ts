import { describe, expect, it } from "vitest";
import { buildRbxlx, gameExportSpecSchema, gameFileName, type GameExportSpec } from "@/lib/game-export";

const spec: GameExportSpec = {
  titre: "Lune Aventure",
  description: "Un petit jeu d'aventure avec une zone de départ et un script serveur.",
  baseplate: true,
  spawn: true,
  scripts: [{ chemin: "ServerScriptService", nom: "Main", type: "Script", code: "if 1 < 2 then print(\"Luna & Studio\") end" }],
  parts: [{ chemin: "Workspace/Zone", nom: "Tour", modele: "Chateau", classe: "Part", position: [4, 10, -8], taille: [8, 20, 8], rotation: [0, 45, 0], couleur: [120, 90, 180], forme: "Block", materiau: "SmoothPlastic", ancre: true, canCollide: true, transparence: 0, castShadow: true }],
};

describe("Export de jeu Roblox", () => {
  it("produit un lieu XML avec services, dossiers, scène et source Luau échappée", () => {
    const output = buildRbxlx(spec);
    expect(output.startsWith('<?xml version="1.0" encoding="utf-8"?>')).toBe(true);
    expect(output).toContain('<Item class="ServerScriptService"');
    expect(output).toContain('<Item class="Folder"');
    expect(output).toContain('<Item class="Model"');
    expect(output).toContain('<ProtectedString name="Source">if 1 &lt; 2 then print(&quot;Luna &amp; Studio&quot;) end</ProtectedString>');
    expect(output).toContain('<Color3 name="Color"><R>0.47059</R><G>0.35294</G><B>0.70588</B></Color3>');
    expect(output.match(/class="SpawnLocation"/g)).toHaveLength(1);
  });

  it("refuse les doublons, les tableaux vides et les lots trop volumineux", () => {
    expect(gameExportSpecSchema.safeParse({ ...spec, scripts: [] }).success).toBe(false);
    expect(gameExportSpecSchema.safeParse({ ...spec, scripts: [spec.scripts[0], spec.scripts[0]] }).success).toBe(false);
    expect(gameExportSpecSchema.safeParse({ ...spec, scripts: [{ ...spec.scripts[0], code: "x".repeat(150001) }] }).success).toBe(false);
    expect(gameExportSpecSchema.safeParse({ ...spec, parts: [...spec.parts, ...spec.parts] }).success).toBe(false);
  });

  it("crée un nom de fichier .rbxlx sûr", () => {
    expect(gameFileName("Lune : Aventure / Forêt")).toBe("Lune-Aventure-Foret.rbxlx");
    expect(gameFileName("???")).toBe("Jeu-Luna.rbxlx");
  });
});

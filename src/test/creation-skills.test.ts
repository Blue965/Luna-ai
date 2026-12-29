import { describe, expect, it } from "vitest";
import { CREATION_SKILLS, selectCreationSkills, skillsForAssistant } from "@/server/creation-skills";

describe("Luna creation skills", () => {
  it.each(["world-building", "ui-design", "animation", "vfx"])("makes %s available to Chat Luna and Atelier", (id) => {
    expect(skillsForAssistant("mission").some((skill) => skill.id === id)).toBe(true);
    expect(skillsForAssistant("atelier").some((skill) => skill.id === id)).toBe(true);
  });

  it("retains verification for every assistant", () => {
    for (const assistant of ["atelier", "clinique", "gameplay", "mission"] as const) {
      expect(skillsForAssistant(assistant).some((skill) => skill.id === "verification")).toBe(true);
    }
  });

  it("keeps economy advice focused rather than activating VFX or builds", () => {
    expect(skillsForAssistant("gameplay").map((skill) => skill.id)).toEqual(["game-design", "combat-abilities", "verification"]);
  });

  it("adds advanced Roblox methods to the relevant assistants", () => {
    for (const id of ["performance", "procedural-generation", "npc-ai", "combat-abilities"]) {
      expect(skillsForAssistant("mission").some((skill) => skill.id === id)).toBe(true);
    }
  });

  it("loads only relevant skills and always keeps verification", () => {
    const selected = selectCreationSkills("mission", "Crée un NPC zombie avec Pathfinding, une attaque et sans lag");
    expect(selected.map((skill) => skill.id)).toEqual(["performance", "npc-ai", "combat-abilities", "verification"]);
    expect(selected.length).toBeLessThanOrEqual(4);
  });

  it("registers each skill once", () => {
    expect(new Set(CREATION_SKILLS.map((skill) => skill.id)).size).toBe(CREATION_SKILLS.length);
  });
  it("keeps GUI, animation, VFX, SFX and server architecture for a complete exported game", () => {
    const ids = selectCreationSkills("mission", "Crée un jeu complet en .rbxlx avec GUI, animations, VFX, SFX et mesh").map((skill) => skill.id);
    for (const id of ["ui-design", "animation", "vfx", "audio-mesh-models", "systems", "verification"]) expect(ids).toContain(id);
    expect(ids.length).toBeLessThanOrEqual(9);
  });
  it("loads the Blender MCP method for 3D scene requests", () => {
    expect(skillsForAssistant("mission").some((skill) => skill.id === "blender-3d")).toBe(true);
    expect(skillsForAssistant("atelier").some((skill) => skill.id === "blender-3d")).toBe(true);
    const ids = selectCreationSkills("mission", "Crée un décor 3D dans Blender avec bpy").map((skill) => skill.id);
    expect(ids).toContain("blender-3d");
    expect(ids).toContain("verification");
  });
});
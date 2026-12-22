import { describe, expect, it } from "vitest";
import {
  BUILTIN_MODELS,
  DEFAULT_BUILTIN_MODEL,
  type ModelBrand,
} from "@/lib/types";
import { preferencesSchema } from "@/lib/validation";
import { parsePreferences } from "@/server/preferences";

describe("Luna model catalog", () => {
  it("lists unique models from the major AI brands", () => {
    const ids = BUILTIN_MODELS.map((model) => model.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(DEFAULT_BUILTIN_MODEL);
    expect(BUILTIN_MODELS.length).toBeGreaterThanOrEqual(15);

    const brands = new Set<string>(BUILTIN_MODELS.map((model) => model.brand));
    const required: ModelBrand[] = [
      "openai",
      "google",
      "anthropic",
      "deepseek",
      "qwen",
    ];
    for (const brand of required) expect(brands.has(brand)).toBe(true);

    for (const model of BUILTIN_MODELS) {
      expect(model.label.length).toBeGreaterThan(2);
      expect(model.note.length).toBeGreaterThan(10);
      expect(model.provider.length).toBeGreaterThan(2);
    }
  });

  it("accepts every catalog model in preferences validation and parsing", () => {
    for (const model of BUILTIN_MODELS) {
      const preferences = {
        defaultLevel: "intermediaire" as const,
        defaultScriptType: "Script" as const,
        defaultFocus: "general" as const,
        detailLevel: "detaille" as const,
        reduceMotion: false,
        builtinModel: model.id,
      };
      const parsed = preferencesSchema.safeParse(preferences);
      expect(parsed.success, model.id).toBe(true);
      expect(parsePreferences(JSON.stringify(preferences)).builtinModel).toBe(
        model.id,
      );
    }
  });

  it("drops unknown models from stored preferences", () => {
    expect(
      parsePreferences(JSON.stringify({ builtinModel: "inconnu/modele" }))
        .builtinModel,
    ).toBeUndefined();
  });
});

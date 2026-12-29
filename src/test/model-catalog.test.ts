import { describe, expect, it } from "vitest";
import {
  BUILTIN_MODELS,
  DEFAULT_BUILTIN_MODEL,
  LEGACY_MODEL_ALIASES,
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

  it("lists every keyless and free gateway with :free models", () => {
    const free = BUILTIN_MODELS.filter((model) => model.tag === "Gratuit");
    expect(free.length).toBeGreaterThanOrEqual(60);
    for (const model of free) {
      expect(model.id.endsWith(":free"), model.id).toBe(true);
      expect(model.note.length).toBeGreaterThan(10);
    }
    const providers = new Set(free.map((model) => model.provider));
    for (const provider of [
      "FLM",
      "GrexLabs",
      "Pollinations",
      "OpenRouter",
      "xKiro",
      "OrcaRouter",
      "Requesty",
    ]) {
      expect(providers.has(provider), provider).toBe(true);
    }
  });

  it("drops unknown models from stored preferences", () => {
    expect(
      parsePreferences(JSON.stringify({ builtinModel: "inconnu/modele" }))
        .builtinModel,
    ).toBeUndefined();
  });

  it("omits unverified gateway models removed from the catalog", () => {
    const ids = BUILTIN_MODELS.map((model) => model.id);
    expect(ids).not.toContain("openrouter/scaledown/toolcall-fast:free");
    expect(ids).not.toContain("xkiro/meta/muse-ember-1.1:free");
    expect(ids).not.toContain("xkiro/subquadratic/subq-savant-1.4:free");
  });

  it("migrates saved legacy model identifiers instead of dropping them", () => {
    for (const [legacy, migrated] of Object.entries(LEGACY_MODEL_ALIASES)) {
      expect(
        BUILTIN_MODELS.some((model) => model.id === migrated),
        migrated,
      ).toBe(true);
      expect(
        parsePreferences(JSON.stringify({ builtinModel: legacy })).builtinModel,
        legacy,
      ).toBe(migrated);

      const parsed = preferencesSchema.safeParse({
        defaultLevel: "intermediaire",
        defaultScriptType: "Script",
        defaultFocus: "general",
        detailLevel: "detaille",
        reduceMotion: false,
        builtinModel: legacy,
      });
      expect(parsed.success, legacy).toBe(true);
      if (parsed.success) expect(parsed.data.builtinModel).toBe(migrated);
    }
  });
});

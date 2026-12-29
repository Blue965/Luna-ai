import { describe, expect, it } from "vitest";
import { BUILTIN_MODELS, isAutoModel } from "@/lib/types";
import {
  isProviderConfigured,
  modelAvailability,
  resolveRoutes,
  routesForModel,
} from "@/server/model-routes";

describe("Luna model routes", () => {
  it("keeps a verified route for every catalog model, Auto only for Auto entries", () => {
    for (const model of BUILTIN_MODELS) {
      const routes = routesForModel(model.id);
      expect(routes.length, model.id).toBeGreaterThan(0);
      const auto = isAutoModel(model.id);
      expect(
        routes.every((route) => route.mode === (auto ? "auto" : "exact")),
        model.id,
      ).toBe(true);
    }
  });

  it("maps catalog entries to the exact upstream identifiers verified on each gateway", () => {
    expect(
      routesForModel("openai/gpt-6-astra").map((route) => route.provider),
    ).toEqual(["lovable", "openrouter", "requesty", "orcarouter", "xkiro"]);
    expect(routesForModel("requesty/gpt-6-luna")[0]).toEqual({
      provider: "requesty",
      model: "openai/gpt-6-luna",
      mode: "exact",
    });
    expect(routesForModel("requesty/anthropic/claude-sonnet-4.6")).toEqual([
      {
        provider: "requesty",
        model: "anthropic/claude-sonnet-4-6",
        mode: "exact",
      },
      {
        provider: "openrouter",
        model: "anthropic/claude-sonnet-4.6",
        mode: "exact",
      },
      {
        provider: "orcarouter",
        model: "anthropic/claude-sonnet-4.6",
        mode: "exact",
      },
      {
        provider: "xkiro",
        model: "anthropic/claude-sonnet-4.6",
        mode: "exact",
      },
    ]);
    expect(routesForModel("requesty/anthropic/claude-opus-4.6")[0]).toEqual({
      provider: "requesty",
      model: "anthropic/claude-opus-4-6",
      mode: "exact",
    });
    expect(
      routesForModel("orcarouter/qwen/qwen3.8-max").map(
        (route) => `${route.provider}:${route.model}`,
      ),
    ).toEqual([
      "orcarouter:qwen/qwen3.8-max",
      "requesty:alibaba/qwen3.8-max",
      "xkiro:qwen/qwen3.8-max",
    ]);
    expect(routesForModel("google/gemini-4-argon")).toContainEqual({
      provider: "requesty",
      model: "vertex/gemini-4-argon",
      mode: "exact",
    });
    expect(routesForModel("google/gemini-3.8-flash")).toContainEqual({
      provider: "requesty",
      model: "vertex/gemini-3.8-flash",
      mode: "exact",
    });
    expect(routesForModel("groq/openai/gpt-oss-120b")).toEqual([
      { provider: "groq", model: "openai/gpt-oss-120b", mode: "exact" },
      { provider: "openrouter", model: "openai/gpt-oss-120b", mode: "exact" },
      {
        provider: "requesty",
        model: "groq/openai/gpt-oss-120b",
        mode: "exact",
      },
    ]);
    expect(routesForModel("groq/llama-3.3-70b-versatile")).toEqual([
      { provider: "groq", model: "llama-3.3-70b-versatile", mode: "exact" },
    ]);
    expect(routesForModel("cohere/command-a-03-2025")).toEqual([
      { provider: "cohere", model: "command-a-03-2025", mode: "exact" },
    ]);
    expect(routesForModel("requesty/xai/grok-4")).toEqual([
      { provider: "requesty", model: "xai/grok-4", mode: "exact" },
    ]);
    expect(routesForModel("requesty/google/gemma-4-31b-it:free")).toEqual([
      { provider: "requesty", model: "google/gemma-4-31b-it", mode: "exact" },
    ]);
    expect(routesForModel("xkiro/cohere/command-a:free")).toEqual([
      { provider: "xkiro", model: "cohere/command-a", mode: "exact" },
    ]);
    expect(routesForModel("openrouter/openrouter/free:free")[0]).toEqual({
      provider: "openrouter",
      model: "openrouter/free",
      mode: "auto",
    });
    expect(routesForModel("orcarouter/orcarouter/free:free")[0]).toEqual({
      provider: "orcarouter",
      model: "orcarouter/free",
      mode: "auto",
    });
    expect(routesForModel("pollinations/text:free")[0]).toEqual({
      provider: "pollinations",
      model: null,
      mode: "auto",
    });
  });

  it("computes availability from configured env keys without exposing any secret", () => {
    const availability = modelAvailability({});
    expect(availability["openai/gpt-6-astra"]?.available).toBe(false);
    expect(
      availability["openai/gpt-6-astra"]?.routes.map(
        (route) => route.configured,
      ),
    ).toEqual([false, false, false, false, false]);
    expect(availability["openai/gpt-6-astra"]?.reason).toContain(
      "Luna Gateway",
    );
    expect(availability["openai/gpt-6-astra"]?.reason).toContain("OpenRouter");
    expect(
      availability["requesty/anthropic/claude-sonnet-4.6"]?.available,
    ).toBe(false);

    expect(availability["flm/auto:free"]?.available).toBe(true);
    expect(availability["flm/auto:free"]?.activeProvider).toBe("flm");
    expect(availability["flm/auto:free"]?.activeModel).toBe("auto");
    expect(
      availability["openrouter/openrouter/free:free"]?.activeProvider,
    ).toBe("flm");
    expect(availability["openrouter/openrouter/free:free"]?.mode).toBe("auto");
  });

  it("offers a verified cross-gateway route when only OpenRouter is configured", () => {
    const secret = "super-secret-openrouter-key";
    const availability = modelAvailability({ OPENROUTER_API_KEY: secret });

    expect(availability["openai/gpt-6-astra"]?.available).toBe(true);
    expect(availability["openai/gpt-6-astra"]?.activeProvider).toBe(
      "openrouter",
    );
    expect(availability["openai/gpt-6-astra"]?.activeModel).toBe(
      "openai/gpt-6-astra",
    );

    expect(availability["requesty/gpt-6-luna"]?.available).toBe(true);
    expect(availability["requesty/gpt-6-luna"]?.activeProvider).toBe(
      "openrouter",
    );
    expect(availability["requesty/gpt-6-luna"]?.activeModel).toBe(
      "openai/gpt-6-luna",
    );

    expect(
      availability["requesty/anthropic/claude-sonnet-4.6"]?.activeProvider,
    ).toBe("openrouter");
    expect(
      availability["requesty/anthropic/claude-sonnet-4.6"]?.activeModel,
    ).toBe("anthropic/claude-sonnet-4.6");

    expect(availability["groq/openai/gpt-oss-120b"]?.activeProvider).toBe(
      "openrouter",
    );
    expect(availability["groq/openai/gpt-oss-120b"]?.activeModel).toBe(
      "openai/gpt-oss-120b",
    );

    // Modèles dont aucune route vérifiée n'existe chez OpenRouter.
    expect(availability["requesty/deepseek/deepseek-reasoner"]?.available).toBe(
      false,
    );
    expect(availability["orcarouter/qwen/qwen3.8-max"]?.available).toBe(false);
    expect(availability["cohere/command-a-03-2025"]?.available).toBe(false);
    expect(availability["groq/llama-3.3-70b-versatile"]?.available).toBe(false);
    expect(availability["requesty/xai/grok-4"]?.available).toBe(false);
    expect(availability["openrouter/z-ai/glm-5.3:free"]?.available).toBe(true);

    expect(JSON.stringify(availability)).not.toContain(secret);
  });

  it("uses Requesty aliases and cross-gateway routes when only Requesty is configured", () => {
    const availability = modelAvailability({
      REQUESTY_API_KEY: "requesty-secret",
    });

    expect(availability["openai/gpt-6-astra"]?.activeProvider).toBe("requesty");
    expect(
      availability["requesty/anthropic/claude-sonnet-4.6"]?.activeModel,
    ).toBe("anthropic/claude-sonnet-4-6");
    expect(availability["google/gemini-4-argon"]?.activeProvider).toBe(
      "requesty",
    );
    expect(availability["google/gemini-4-argon"]?.activeModel).toBe(
      "vertex/gemini-4-argon",
    );
    expect(availability["orcarouter/qwen/qwen3.8-max"]?.activeProvider).toBe(
      "requesty",
    );
    expect(availability["orcarouter/qwen/qwen3.8-max"]?.activeModel).toBe(
      "alibaba/qwen3.8-max",
    );
    expect(availability["groq/openai/gpt-oss-120b"]?.activeProvider).toBe(
      "requesty",
    );
    expect(
      availability["requesty/google/gemma-4-31b-it:free"]?.activeModel,
    ).toBe("google/gemma-4-31b-it");
    expect(availability["openrouter/z-ai/glm-5.3:free"]?.available).toBe(false);
  });

  it("keeps the Luna Gateway first for its four models when configured", () => {
    const availability = modelAvailability({
      LOVABLE_API_KEY: "lovable-secret",
    });
    for (const id of [
      "openai/gpt-6-astra",
      "openai/gpt-6-sol",
      "google/gemini-4-argon",
      "google/gemini-3.8-flash",
    ]) {
      expect(availability[id]?.available, id).toBe(true);
      expect(availability[id]?.activeProvider, id).toBe("lovable");
      expect(availability[id]?.activeProviderLabel, id).toBe("Luna Gateway");
    }
    expect(
      availability["requesty/anthropic/claude-sonnet-4.6"]?.available,
    ).toBe(false);
  });

  it("recognises keyless providers and filters routes with resolveRoutes", () => {
    expect(isProviderConfigured("flm", {})).toBe(true);
    expect(isProviderConfigured("pollinations", {})).toBe(true);
    expect(isProviderConfigured("openrouter", {})).toBe(false);
    expect(
      isProviderConfigured("openrouter", { OPENROUTER_API_KEY: "   " }),
    ).toBe(false);
    expect(
      resolveRoutes("requesty/anthropic/claude-sonnet-4.6", {
        OPENROUTER_API_KEY: "ok",
      }).map((route) => route.provider),
    ).toEqual(["openrouter"]);
    expect(
      resolveRoutes("flm/auto:free", {}).map((route) => route.provider),
    ).toEqual(["flm", "grexlabs", "pollinations"]);
  });
});

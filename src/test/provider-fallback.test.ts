import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiGatewayError, callLuna } from "@/server/provider";

function resetProviderEnv() {
  vi.stubEnv("XKIRO_API_KEY", "");
  vi.stubEnv("ORCAROUTER_API_KEY", "");
  vi.stubEnv("REQUESTY_API_KEY", "");
  vi.stubEnv("GROQ_API_KEY", "");
  vi.stubEnv("COHERE_API_KEY", "");
  vi.stubEnv("LOVABLE_API_KEY", "");
  vi.stubEnv("OPENROUTER_API_KEY", "");
}

function chatJson(content: string, extra: Record<string, unknown> = {}) {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      ...extra,
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

async function captureError(run: () => Promise<unknown>): Promise<unknown> {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("La promesse devait échouer.");
}

describe("Luna provider routing", () => {
  beforeEach(resetProviderEnv);

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends the selected exact model to its owning gateway and reports route metadata", async () => {
    vi.stubEnv("REQUESTY_API_KEY", "requesty-test");
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        chatJson("Réponse Requesty", { model: "anthropic/claude-sonnet-4.6" }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "requesty/anthropic/claude-sonnet-4.6",
    );

    expect(result).toEqual({
      content: "Réponse Requesty",
      provider: "requesty",
      demo: false,
      model: {
        requestedModel: "requesty/anthropic/claude-sonnet-4.6",
        requestedLabel: "Claude Sonnet 4.6",
        mode: "exact",
        provider: "requesty",
        providerLabel: "Requesty",
        sentModel: "anthropic/claude-sonnet-4-6",
        servedModel: "anthropic/claude-sonnet-4.6",
        fallback: false,
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://router.requesty.ai/v1/chat/completions",
    );
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer requesty-test");
    const body = JSON.parse(String(init.body)) as { model?: string };
    expect(body.model).toBe("anthropic/claude-sonnet-4-6");
  });

  it("falls back only to another gateway that serves the exact same model, with visible fallback metadata", async () => {
    vi.stubEnv("REQUESTY_API_KEY", "requesty-test");
    vi.stubEnv("OPENROUTER_API_KEY", "openrouter-test");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { message: "Requesty indisponible" } }),
          { status: 503 },
        ),
      )
      .mockResolvedValueOnce(
        chatJson("Réponse OpenRouter", {
          model: "anthropic/claude-sonnet-4.6",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "requesty/anthropic/claude-sonnet-4.6",
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
    const secondBody = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit).body),
    ) as { model?: string };
    expect(secondBody.model).toBe("anthropic/claude-sonnet-4.6");
    expect(result.provider).toBe("openrouter");
    expect(result.content).toBe("Réponse OpenRouter");
    expect(result.model).toEqual({
      requestedModel: "requesty/anthropic/claude-sonnet-4.6",
      requestedLabel: "Claude Sonnet 4.6",
      mode: "exact",
      provider: "openrouter",
      providerLabel: "OpenRouter",
      sentModel: "anthropic/claude-sonnet-4.6",
      servedModel: "anthropic/claude-sonnet-4.6",
      fallback: true,
      failedProviders: ["Requesty"],
      fallbackReason: "échec de Requesty",
    });
  });

  it("uses another configured gateway for the exact same model when the owning provider has no key", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "openrouter-test");
    const fetchMock = vi.fn().mockResolvedValue(
      chatJson("Réponse OpenRouter", {
        model: "anthropic/claude-sonnet-4.6",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "requesty/anthropic/claude-sonnet-4.6",
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
    const body = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit).body),
    ) as { model?: string };
    expect(body.model).toBe("anthropic/claude-sonnet-4.6");
    expect(result.provider).toBe("openrouter");
    expect(result.model.fallback).toBe(true);
    expect(result.model.failedProviders).toBeUndefined();
    expect(result.model.fallbackReason).toBe(
      "Requesty non configuré sur le serveur",
    );
  });

  it("returns a clear error instead of a keyless unrelated fallback when no route is configured", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const error = await captureError(() =>
      callLuna(
        "Système",
        [{ role: "user", content: "Bonjour" }],
        "requesty/anthropic/claude-sonnet-4.6",
      ),
    );

    expect(error).toBeInstanceOf(AiGatewayError);
    expect((error as AiGatewayError).status).toBe(503);
    expect((error as AiGatewayError).message).toContain(
      "requesty/anthropic/claude-sonnet-4.6",
    );
    expect((error as AiGatewayError).message).toContain("Claude Sonnet 4.6");
    expect((error as AiGatewayError).message).toContain(
      "Routes vérifiées : Requesty, OpenRouter, OrcaRouter, xKiro",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not substitute an unrelated free model when the selected model fails", async () => {
    vi.stubEnv("REQUESTY_API_KEY", "requesty-test");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Limite atteinte" } }), {
        status: 429,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const error = await captureError(() =>
      callLuna(
        "Système",
        [{ role: "user", content: "Bonjour" }],
        "requesty/anthropic/claude-sonnet-4.6",
      ),
    );

    expect(error).toBeInstanceOf(AiGatewayError);
    expect((error as AiGatewayError).status).toBe(503);
    expect((error as AiGatewayError).message).toContain(
      "Passerelles essayées : Requesty",
    );
    expect((error as AiGatewayError).message).toContain("Limite atteinte");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://router.requesty.ai/v1/chat/completions",
    );
  });

  it("never walks an OpenRouter free-model chain for a selected OpenRouter model", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "openrouter-test");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Modèle saturé" } }), {
        status: 429,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const error = await captureError(() =>
      callLuna(
        "Système",
        [{ role: "user", content: "Bonjour" }],
        "openrouter/z-ai/glm-5.3:free",
      ),
    );

    expect(error).toBeInstanceOf(AiGatewayError);
    expect((error as AiGatewayError).status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit).body),
    ) as { model?: string };
    expect(body.model).toBe("z-ai/glm-5.3:free");
    expect((error as AiGatewayError).message).toContain(
      "Passerelles essayées : OpenRouter",
    );
  });

  it("rejects an unknown model with a clear error before any network call", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const error = await captureError(() =>
      callLuna(
        "Système",
        [{ role: "user", content: "Bonjour" }],
        "inconnu/modele",
      ),
    );

    expect(error).toBeInstanceOf(AiGatewayError);
    expect((error as AiGatewayError).status).toBe(503);
    expect((error as AiGatewayError).message).toContain(
      "aucune route vérifiée",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["groq/openai/gpt-oss-20b", "medium"],
    ["groq/llama-3.3-70b-versatile", undefined],
  ])("sends a supported effort parameter for %s", async (model, effort) => {
    vi.stubEnv("GROQ_API_KEY", "test");
    const fetchMock = vi.fn(async (_url: string, options: RequestInit) => {
      const body = JSON.parse(String(options.body));
      expect(body.model).toBe(model.slice(5));
      expect(body.reasoning_effort).toBe(effort);
      expect(body.messages[0].content).toContain("test concret");
      return chatJson("OK");
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(
      (
        await callLuna(
          "Studio",
          [{ role: "user", content: "Bonjour" }],
          model,
          "balanced",
        )
      ).provider,
    ).toBe("groq");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses the current Groq GPT-OSS model", async () => {
    vi.stubEnv("GROQ_API_KEY", "groq-test");
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        chatJson("Réponse Groq", { model: "openai/gpt-oss-120b" }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "groq/openai/gpt-oss-120b",
    );

    expect(result.provider).toBe("groq");
    expect(result.content).toBe("Réponse Groq");
    expect(result.model.sentModel).toBe("openai/gpt-oss-120b");
    expect(result.model.servedModel).toBe("openai/gpt-oss-120b");
    const body = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit).body),
    ) as { model?: string };
    expect(body.model).toBe("openai/gpt-oss-120b");
  });

  it("captures the served model from provider response headers", async () => {
    vi.stubEnv("REQUESTY_API_KEY", "requesty-test");
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ choices: [{ message: { content: "OK" } }] }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
              "x-model-used": "anthropic/claude-sonnet-4-6-2026",
            },
          },
        ),
      ),
    );

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "requesty/anthropic/claude-sonnet-4.6",
    );
    expect(result.model.servedModel).toBe("anthropic/claude-sonnet-4-6-2026");
  });

  it("routes keyless Auto entries directly and reports the gateway-chosen served model", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        chatJson("Réponse FLM directe", { model: "flm/chosen-model" }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "flm/auto:free",
    );

    expect(result).toEqual({
      content: "Réponse FLM directe",
      provider: "flm",
      demo: false,
      model: {
        requestedModel: "flm/auto:free",
        requestedLabel: "FLM Auto",
        mode: "auto",
        provider: "flm",
        providerLabel: "FLM",
        sentModel: "auto",
        servedModel: "flm/chosen-model",
        fallback: false,
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://flm.stonech.at/v1/chat/completions",
    );
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer flm_anonymous");
    const body = JSON.parse(String(init.body)) as {
      model?: string;
      max_tokens?: number;
    };
    expect(body.model).toBe("auto");
    expect(body.max_tokens).toBeLessThanOrEqual(8192);
  });

  it("makes Auto fallback to another Auto gateway explicit", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { message: "GrexLabs saturé" } }),
          {
            status: 429,
          },
        ),
      )
      .mockResolvedValueOnce(chatJson("Réponse FLM repli"));
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "grexlabs/auto:free",
    );

    expect(result.provider).toBe("flm");
    expect(result.content).toBe("Réponse FLM repli");
    expect(result.model).toEqual({
      requestedModel: "grexlabs/auto:free",
      requestedLabel: "GrexLabs Auto",
      mode: "auto",
      provider: "flm",
      providerLabel: "FLM",
      sentModel: "auto",
      servedModel: null,
      fallback: true,
      failedProviders: ["GrexLabs"],
      fallbackReason: "échec de GrexLabs",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://www.grexlabs.in/api/v1/chat/completions",
    );
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://flm.stonech.at/v1/chat/completions",
    );
    const firstBody = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit).body),
    ) as { model?: string };
    const secondBody = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit).body),
    ) as { model?: string };
    expect(firstBody.model).toBe("auto:free");
    expect(secondBody.model).toBe("auto");
  });

  it("sends the gateway's Auto identifier to a configured keyed Auto entry first", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "openrouter-test");
    const fetchMock = vi.fn().mockResolvedValue(
      chatJson("Réponse routeur OpenRouter", {
        model: "google/gemma-4-31b-it:free",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "openrouter/openrouter/free:free",
    );

    expect(result.provider).toBe("openrouter");
    expect(result.model.mode).toBe("auto");
    expect(result.model.sentModel).toBe("openrouter/free");
    expect(result.model.servedModel).toBe("google/gemma-4-31b-it:free");
    expect(result.model.fallback).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit).body),
    ) as { model?: string };
    expect(body.model).toBe("openrouter/free");
  });

  it("normalizes :free palette suffixes for Requesty and OrcaRouter", async () => {
    vi.stubEnv("REQUESTY_API_KEY", "requesty-test");
    vi.stubEnv("ORCAROUTER_API_KEY", "orcarouter-test");
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => chatJson("Réponse gratuite routée"));
    vi.stubGlobal("fetch", fetchMock);

    const requesty = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "requesty/google/gemma-4-31b-it:free",
    );
    expect(requesty.provider).toBe("requesty");
    expect(requesty.model.mode).toBe("exact");
    const requestyBody = JSON.parse(
      String((fetchMock.mock.calls[0]?.[1] as RequestInit).body),
    ) as { model?: string };
    expect(requestyBody.model).toBe("google/gemma-4-31b-it");

    const orcarouter = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "orcarouter/deepseek/deepseek-v4.1-flash-1214-free:free",
    );
    expect(orcarouter.provider).toBe("orcarouter");
    const orcaBody = JSON.parse(
      String((fetchMock.mock.calls[1]?.[1] as RequestInit).body),
    ) as { model?: string };
    expect(orcaBody.model).toBe("deepseek/deepseek-v4.1-flash-1214-free");
  });

  it("normalizes xKiro and OpenRouter free aliases", async () => {
    vi.stubEnv("XKIRO_API_KEY", "xkiro-test");
    vi.stubEnv("OPENROUTER_API_KEY", "openrouter-test");
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => chatJson("Réponse normalisée"));
    vi.stubGlobal("fetch", fetchMock);

    const xkiro = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "xkiro/cohere/command-a:free",
    );
    expect(xkiro.provider).toBe("xkiro");
    expect(
      (
        JSON.parse(
          String((fetchMock.mock.calls[0]?.[1] as RequestInit).body),
        ) as { model?: string }
      ).model,
    ).toBe("cohere/command-a");

    const openrouter = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "openrouter/openrouter/free:free",
    );
    expect(openrouter.provider).toBe("openrouter");
    expect(
      (
        JSON.parse(
          String((fetchMock.mock.calls[1]?.[1] as RequestInit).body),
        ) as { model?: string }
      ).model,
    ).toBe("openrouter/free");
  });
});

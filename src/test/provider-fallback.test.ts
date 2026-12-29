import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callLuna } from "@/server/provider";

describe("Luna provider fallback", () => {
  beforeEach(() => {
    vi.stubEnv("XKIRO_API_KEY", "xkiro-test");
    vi.stubEnv("ORCAROUTER_API_KEY", "orcarouter-test");
    vi.stubEnv("REQUESTY_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("COHERE_API_KEY", "");
    vi.stubEnv("LOVABLE_API_KEY", "");
    vi.stubEnv("OPENROUTER_API_KEY", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("falls back from xKiro to OrcaRouter free model", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { message: "xKiro indisponible" } }),
          { status: 503 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Réponse OrcaRouter" } }],
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "xkiro/qwen/qwen3.8-max:free",
    );

    expect(result).toEqual({
      content: "Réponse OrcaRouter",
      provider: "orcarouter",
      demo: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://api.orcarouter.ai/v1/chat/completions",
    );
  });

  it("uses OrcaRouter model directly when selected", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Réponse directe" } }],
          }),
          { status: 200 },
        ),
      ),
    );

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "orcarouter/qwen/qwen3.8-max",
    );

    expect(result.provider).toBe("orcarouter");
    expect(result.content).toBe("Réponse directe");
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
      return Response.json({ choices: [{ message: { content: "OK" } }] });
    });
    vi.stubGlobal("fetch", fetchMock);
    expect((await callLuna("Studio", [{ role: "user", content: "Bonjour" }], model, "balanced")).provider).toBe("groq");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("uses the current Groq GPT-OSS model", async () => {
    vi.stubEnv("ORCAROUTER_API_KEY", "");
    vi.stubEnv("XKIRO_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "groq-test");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Réponse Groq" } }],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "groq/openai/gpt-oss-120b",
    );

    expect(result.provider).toBe("groq");
    expect(result.content).toBe("Réponse Groq");
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      model?: string;
    };
    expect(body.model).toBe("openai/gpt-oss-120b");
  });

  it("falls back to the server-side OpenRouter free chain when the chosen provider has no key", async () => {
    vi.stubEnv("XKIRO_API_KEY", "");
    vi.stubEnv("ORCAROUTER_API_KEY", "");
    vi.stubEnv("OPENROUTER_API_KEY", "openrouter-test");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Réponse gratuite" } }],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "requesty/anthropic/claude-sonnet-4.6",
    );

    expect(result).toEqual({
      content: "Réponse gratuite",
      provider: "openrouter",
      demo: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      model?: string;
    };
    expect(body.model).toBe("z-ai/glm-5.3:free");
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<
      string,
      string
    >;
    expect(headers.Authorization).toBe("Bearer openrouter-test");
  });

  it("walks the OpenRouter free chain until a model answers", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "openrouter-test");
    vi.stubEnv("XKIRO_API_KEY", "");
    vi.stubEnv("ORCAROUTER_API_KEY", "");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { message: "DeepSeek saturé" } }),
          { status: 429 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Réponse Qwen gratuit" } }],
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "openrouter/deepseek/deepseek-r1:free",
    );

    expect(result.provider).toBe("openrouter");
    expect(result.content).toBe("Réponse Qwen gratuit");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      model?: string;
    };
    const second = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as {
      model?: string;
    };
    expect(first.model).toBe("deepseek/deepseek-r1:free");
    expect(second.model).toBe("z-ai/glm-5.3:free");
  });

  it("works without any configured key thanks to the keyless server fallback", async () => {
    vi.stubEnv("XKIRO_API_KEY", "");
    vi.stubEnv("ORCAROUTER_API_KEY", "");
    vi.stubEnv("REQUESTY_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("COHERE_API_KEY", "");
    vi.stubEnv("LOVABLE_API_KEY", "");
    vi.stubEnv("OPENROUTER_API_KEY", "");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: [{ type: "text", text: "Réponse sans clé" }],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "requesty/anthropic/claude-sonnet-4.6",
    );

    expect(result).toEqual({
      content: "Réponse sans clé",
      provider: "flm",
      demo: false,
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

  it("routes keyless gateway catalog entries directly", async () => {
    vi.stubEnv("XKIRO_API_KEY", "");
    vi.stubEnv("ORCAROUTER_API_KEY", "");
    vi.stubEnv("REQUESTY_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("COHERE_API_KEY", "");
    vi.stubEnv("LOVABLE_API_KEY", "");
    vi.stubEnv("OPENROUTER_API_KEY", "");
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Réponse FLM directe" } }],
        }),
        { status: 200 },
      ),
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
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://flm.stonech.at/v1/chat/completions",
    );
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
      model?: string;
    };
    expect(body.model).toBe("auto");
  });

  it("normalizes :free palette suffixes for Requesty and OrcaRouter", async () => {
    vi.stubEnv("XKIRO_API_KEY", "");
    vi.stubEnv("REQUESTY_API_KEY", "requesty-test");
    vi.stubEnv("ORCAROUTER_API_KEY", "orcarouter-test");
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Réponse gratuite routée" } }],
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const requesty = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "requesty/google/gemma-4-31b-it:free",
    );
    expect(requesty.provider).toBe("requesty");
    const requestyBody = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body),
    ) as { model?: string };
    expect(requestyBody.model).toBe("google/gemma-4-31b-it");

    const orcarouter = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "orcarouter/deepseek/deepseek-v4.1-flash-1214-free:free",
    );
    expect(orcarouter.provider).toBe("orcarouter");
    const orcaBody = JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as {
      model?: string;
    };
    expect(orcaBody.model).toBe("deepseek/deepseek-v4.1-flash-1214-free");
  });

  it("normalizes xKiro and OpenRouter free aliases", async () => {
    vi.stubEnv("XKIRO_API_KEY", "xkiro-test");
    vi.stubEnv("OPENROUTER_API_KEY", "openrouter-test");
    vi.stubEnv("ORCAROUTER_API_KEY", "");
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Réponse normalisée" } }],
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const xkiro = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "xkiro/cohere/command-a:free",
    );
    expect(xkiro.provider).toBe("xkiro");
    expect(
      (
        JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
          model?: string;
        }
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
        JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)) as {
          model?: string;
        }
      ).model,
    ).toBe("openrouter/free");
  });

  it("chains the second keyless provider when the first one fails", async () => {
    vi.stubEnv("XKIRO_API_KEY", "");
    vi.stubEnv("ORCAROUTER_API_KEY", "");
    vi.stubEnv("REQUESTY_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("COHERE_API_KEY", "");
    vi.stubEnv("LOVABLE_API_KEY", "");
    vi.stubEnv("OPENROUTER_API_KEY", "");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "FLM saturé" } }), {
          status: 429,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "Réponse GrexLabs" } }],
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "Système",
      [{ role: "user", content: "Bonjour" }],
      "openai/gpt-6-astra",
    );

    expect(result.provider).toBe("grexlabs");
    expect(result.content).toBe("Réponse GrexLabs");
    expect(fetchMock.mock.calls[1]?.[0]).toBe(
      "https://www.grexlabs.in/api/v1/chat/completions",
    );
  });
});

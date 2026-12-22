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
      "requesty/anthropic/claude-sonnet-4-5",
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
    expect(body.model).toBe("deepseek/deepseek-r1:free");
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
    expect(second.model).toBe("qwen/qwen3-coder:free");
  });
});

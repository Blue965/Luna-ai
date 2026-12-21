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
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("falls back from xKiro to OrcaRouter free model", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "xKiro indisponible" } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: "Réponse OrcaRouter" } }],
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna("Système", [{ role: "user", content: "Bonjour" }], "xkiro/qwen/qwen3.8-max:free");

    expect(result).toEqual({ content: "Réponse OrcaRouter", provider: "orcarouter", demo: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://api.orcarouter.ai/v1/chat/completions");
  });

  it("uses OrcaRouter model directly when selected", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: "Réponse directe" } }],
    }), { status: 200 })));

    const result = await callLuna("Système", [{ role: "user", content: "Bonjour" }], "orcarouter/qwen/qwen3.8-max");

    expect(result.provider).toBe("orcarouter");
    expect(result.content).toBe("Réponse directe");
  });

  it("uses the current Groq GPT-OSS model", async () => {
    vi.stubEnv("ORCAROUTER_API_KEY", "");
    vi.stubEnv("XKIRO_API_KEY", "");
    vi.stubEnv("GROQ_API_KEY", "groq-test");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: "Réponse Groq" } }],
    }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna("Système", [{ role: "user", content: "Bonjour" }], "groq/openai/gpt-oss-120b");

    expect(result.provider).toBe("groq");
    expect(result.content).toBe("Réponse Groq");
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as { model?: string };
    expect(body.model).toBe("openai/gpt-oss-120b");
  });
});

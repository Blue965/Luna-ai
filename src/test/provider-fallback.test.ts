import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callLuna } from "@/server/provider";

describe("Luna provider fallback", () => {
  beforeEach(() => {
    vi.stubEnv("XKIRO_API_KEY", "xkiro-test");
    vi.stubEnv("ORCAROUTER_API_KEY", "requesty-test");
    vi.stubEnv("GROQ_API_KEY", "");
    vi.stubEnv("COHERE_API_KEY", "");
    vi.stubEnv("LOVABLE_API_KEY", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("falls back from xKiro to Requesty free model", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "xKiro indisponible" } }), { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        choices: [{ message: { content: "Réponse Requesty" } }],
      }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna("Système", [{ role: "user", content: "Bonjour" }], "xkiro/qwen/qwen3.8-max:free");

    expect(result).toEqual({ content: "Réponse Requesty", provider: "requesty", demo: false });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("https://router.requesty.ai/v1/chat/completions");
  });

  it("uses Requesty free model directly when selected", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: "Réponse directe" } }],
    }), { status: 200 })));

    const result = await callLuna("Système", [{ role: "user", content: "Bonjour" }], "requesty/google/gemma-4-31b-it");

    expect(result.provider).toBe("requesty");
    expect(result.content).toBe("Réponse directe");
  });
});

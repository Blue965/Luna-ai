import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let storedPreferences: unknown = {};

vi.mock("@/integrations/neon/query-adapter", () => ({
  sqlDb: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { preferences: storedPreferences },
            error: null,
          }),
        }),
      }),
    }),
  },
}));

import {
  USER_PROVIDER_IDS,
  USER_PROVIDERS,
  byokModelId,
  byokModelLabel,
  parseByokModelId,
} from "@/lib/ai-providers";
import {
  decryptProviderKey,
  encryptProviderKey,
  listUserProviders,
  providerKeyHint,
  removeUserProvider,
  saveUserProvider,
  verifyProviderKey,
} from "@/server/user-providers";
import { callLuna } from "@/server/provider";

const SECRET_KEY = "sk-test-secret-0123456789";

beforeEach(() => {
  vi.stubEnv("LUNA_PROVIDER_ENCRYPTION_KEY", "test-encryption-secret");
  storedPreferences = {};
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("personal AI providers (BYOK)", () => {
  it("exposes OpenAI, Gemini and DeepSeek with their OpenAI-compatible endpoints", () => {
    expect(USER_PROVIDER_IDS).toEqual(["openai", "gemini", "deepseek"]);
    expect(USER_PROVIDERS.openai.baseUrl).toBe("https://api.openai.com/v1");
    expect(USER_PROVIDERS.gemini.baseUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta/openai",
    );
    expect(USER_PROVIDERS.deepseek.baseUrl).toBe("https://api.deepseek.com/v1");
    for (const def of Object.values(USER_PROVIDERS)) {
      expect(def.models.length).toBeGreaterThan(0);
      expect(def.keysUrl.startsWith("https://")).toBe(true);
    }
  });

  it("parses and labels byok model identifiers", () => {
    expect(parseByokModelId("byok/openai/gpt-6-astra")).toEqual({
      provider: "openai",
      model: "gpt-6-astra",
    });
    expect(
      parseByokModelId("byok/deepseek/deepseek-reasoner"),
    ).toEqual({ provider: "deepseek", model: "deepseek-reasoner" });
    expect(parseByokModelId("byok/unknown/model")).toBeNull();
    expect(parseByokModelId("openai/gpt-6-astra")).toBeNull();
    expect(parseByokModelId("byok/openai/")).toBeNull();
    expect(byokModelId("gemini", "gemini-4-argon")).toBe(
      "byok/gemini/gemini-4-argon",
    );
    expect(byokModelLabel("byok/openai/gpt-6-astra")).toBe(
      "OpenAI · GPT-6 Astra",
    );
  });

  it("encrypts keys at rest and never exposes the plain key", async () => {
    const encrypted = await encryptProviderKey(SECRET_KEY);
    expect(encrypted).not.toContain(SECRET_KEY);
    expect(encrypted.startsWith("v1.")).toBe(true);
    expect(await decryptProviderKey(encrypted)).toBe(SECRET_KEY);
    expect(providerKeyHint(SECRET_KEY)).toBe("••••••••6789");
  });

  it("stores providers encrypted, preserves reserved fields and hides the key", async () => {
    const verify = vi.fn(async () => ({ verified: true }));
    const raw = { credits: { remaining: 5 }, lunaLearning: { lessons: [] } };
    const saved = await saveUserProvider(
      raw,
      {
        provider: "openai",
        model: "gpt-6-astra",
        apiKey: SECRET_KEY,
      },
      verify,
    );
    expect(verify).toHaveBeenCalledTimes(1);
    expect(saved.verified).toBe(true);
    expect(JSON.stringify(saved.preferences)).not.toContain(SECRET_KEY);
    expect(saved.preferences.credits).toEqual({ remaining: 5 });
    const listed = listUserProviders(saved.preferences);
    expect(listed).toEqual([
      {
        provider: "openai",
        model: "gpt-6-astra",
        keyHint: "••••••••6789",
        addedAt: expect.any(String),
        verified: true,
      },
    ]);
    expect(JSON.stringify(listed)).not.toContain(SECRET_KEY);
  });

  it("rejects a key refused by the provider during verification", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      verifyProviderKey(USER_PROVIDERS.openai, SECRET_KEY),
    ).rejects.toThrow(/Clé refusée par OpenAI/);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.openai.com/v1/models",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: `Bearer ${SECRET_KEY}`,
        }),
      }),
    );
  });

  it("keeps the existing key when updating the model and resets model on delete", async () => {
    const verify = vi.fn(async () => ({ verified: true }));
    const first = await saveUserProvider(
      {},
      { provider: "deepseek", model: "deepseek-chat", apiKey: SECRET_KEY },
      verify,
    );
    const second = await saveUserProvider(
      { ...first.preferences, builtinModel: "byok/deepseek/deepseek-reasoner" },
      { provider: "deepseek", model: "deepseek-reasoner" },
      verify,
    );
    expect(verify).toHaveBeenCalledTimes(1);
    expect(second.provider.keyHint).toBe("••••••••6789");
    expect(second.provider.model).toBe("deepseek-reasoner");
    const removed = removeUserProvider(second.preferences, "deepseek");
    expect(listUserProviders(removed.preferences)).toEqual([]);
    expect(removed.resetModel).toBe(true);
    expect(removed.preferences.builtinModel).toBeUndefined();
  });

  it("calls the user's provider directly with the decrypted key", async () => {
    const encrypted = await encryptProviderKey(SECRET_KEY);
    storedPreferences = {
      aiProviders: {
        openai: {
          key: encrypted,
          hint: "••••••••6789",
          model: "gpt-6-astra",
          addedAt: new Date().toISOString(),
          verified: true,
        },
      },
    };
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "Bonjour depuis OpenAI" } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await callLuna(
      "system",
      [{ role: "user", content: "salut" }],
      "byok/openai/gpt-6-astra",
      "standard",
      undefined,
      { userId: "user-1" },
    );
    expect(result.content).toBe("Bonjour depuis OpenAI");
    expect(result.provider).toBe("openai");
    expect(result.model.providerLabel).toBe("OpenAI (ta clé)");
    expect(result.model.sentModel).toBe("gpt-6-astra");
    expect(result.model.requestedModel).toBe("byok/openai/gpt-6-astra");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect(
      (init.headers as Record<string, string>).Authorization,
    ).toBe(`Bearer ${SECRET_KEY}`);
    expect(JSON.parse(String(init.body)).model).toBe("gpt-6-astra");
  });

  it("fails clearly when no provider key is stored", async () => {
    storedPreferences = {};
    vi.stubGlobal("fetch", vi.fn());
    await expect(
      callLuna(
        "system",
        [{ role: "user", content: "salut" }],
        "byok/openai/gpt-6-astra",
        "standard",
        undefined,
        { userId: "user-1" },
      ),
    ).rejects.toThrow(/Aucune clé OpenAI/);
  });
});

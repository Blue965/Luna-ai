import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CHATGPT_MODEL_STORAGE_KEY,
  chatgptModelId,
  chatgptModelLabel,
  chatgptModelOptions,
  getCachedChatGptModels,
  isChatGptModelId,
  parseChatGptModelId,
  setCachedChatGptModels,
} from "@/lib/chatgpt-models";
import { DEFAULT_BUILTIN_MODEL, normalizeUserModelId } from "@/lib/types";
import {
  missionLocalCancelSchema,
  missionLocalStartSchema,
  preferencesSchema,
} from "@/lib/validation";
import { AiGatewayError, callLuna } from "@/server/provider";

afterEach(() => {
  window.localStorage.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("modèles de l'abonnement ChatGPT", () => {
  it("construit et analyse un identifiant chatgpt/<slug>", () => {
    expect(chatgptModelId("gpt-6-codex")).toBe("chatgpt/gpt-6-codex");
    expect(parseChatGptModelId("chatgpt/gpt-6-codex")).toEqual({
      slug: "gpt-6-codex",
    });
    expect(isChatGptModelId("chatgpt/gpt-6-codex")).toBe(true);
    expect(normalizeUserModelId("chatgpt/gpt-6-codex")).toBe(
      "chatgpt/gpt-6-codex",
    );
    expect(normalizeUserModelId("chatgpt/")).toBeUndefined();
    expect(normalizeUserModelId("chatgpt/bad slug")).toBeUndefined();
    expect(normalizeUserModelId("gpt-6-codex")).toBeUndefined();
  });

  it("refuse les modèles ChatGPT dans callLuna hors flux local desktop", async () => {
    await expect(
      callLuna("system", [], "chatgpt/gpt-6-codex", "standard"),
    ).rejects.toBeInstanceOf(AiGatewayError);
    await expect(
      callLuna("system", [], "chatgpt/gpt-6-codex", "standard"),
    ).rejects.toThrow(/Luna Desktop/);
  });

  it("nettoie, déduplique et mémorise le catalogue local", () => {
    const normalized = setCachedChatGptModels([
      { slug: "gpt-6-codex", label: "  GPT-6 Codex  " },
      { slug: "gpt-6-codex", label: "Doublon" },
      { slug: "gpt-6-mini" },
      { slug: "bad slug", label: "Invalide" },
      null,
      { label: "Sans slug" },
    ]);
    expect(normalized).toEqual([
      { slug: "gpt-6-codex", label: "GPT-6 Codex" },
      { slug: "gpt-6-mini", label: "gpt-6-mini" },
    ]);
    expect(getCachedChatGptModels()).toEqual(normalized);
    expect(
      JSON.parse(window.localStorage.getItem(CHATGPT_MODEL_STORAGE_KEY) ?? "[]"),
    ).toEqual(normalized);
  });

  it("tolère un cache local corrompu ou absent", () => {
    window.localStorage.setItem(CHATGPT_MODEL_STORAGE_KEY, "{pas du json");
    expect(getCachedChatGptModels()).toEqual([]);
    window.localStorage.removeItem(CHATGPT_MODEL_STORAGE_KEY);
    expect(getCachedChatGptModels()).toEqual([]);
  });

  it("produit des libellés et options à partir du catalogue", () => {
    const models = [{ slug: "gpt-6-astra", label: "GPT-6 Astra" }];
    expect(chatgptModelLabel("chatgpt/gpt-6-astra", models)).toBe(
      "ChatGPT · GPT-6 Astra",
    );
    expect(chatgptModelLabel("chatgpt/inconnu", models)).toBe(
      "ChatGPT · inconnu",
    );
    expect(chatgptModelLabel(DEFAULT_BUILTIN_MODEL, models)).toBe(
      DEFAULT_BUILTIN_MODEL,
    );
    expect(chatgptModelOptions(models)).toEqual([
      {
        id: "chatgpt/gpt-6-astra",
        slug: "gpt-6-astra",
        label: "GPT-6 Astra",
      },
    ]);
  });

  it("accepte chatgpt/<slug> dans les préférences validées", () => {
    const parsed = preferencesSchema.safeParse({
      defaultLevel: "debutant",
      defaultScriptType: "Script",
      defaultFocus: "general",
      detailLevel: "concis",
      reduceMotion: false,
      builtinModel: "chatgpt/gpt-6-astra",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.builtinModel).toBe("chatgpt/gpt-6-astra");
    }
  });

  it("valide les schémas locaux start/step/cancel", () => {
    const conversationId = "6f1e2d3c-4b5a-4c6d-8e7f-901234567890";
    const turnId = "7a2b3c4d-5e6f-4a7b-8c9d-012345678901";
    expect(
      missionLocalStartSchema.safeParse({
        kind: "message",
        message: "Bonjour Luna",
        thinkingMode: "balanced",
        questionMode: false,
        conversationId,
      }).success,
    ).toBe(true);
    expect(
      missionLocalStartSchema.safeParse({
        kind: "plan",
        conversationId,
        planId: turnId,
        action: "accept",
        thinkingMode: "thinking",
      }).success,
    ).toBe(true);
    expect(
      missionLocalStartSchema.safeParse({
        kind: "plan",
        conversationId,
        planId: turnId,
        action: "accepter",
      }).success,
    ).toBe(false);
    expect(
      missionLocalCancelSchema.safeParse({ conversationId, turnId }).success,
    ).toBe(true);
    expect(
      missionLocalCancelSchema.safeParse({ conversationId, turnId: "x" })
        .success,
    ).toBe(false);
  });
});

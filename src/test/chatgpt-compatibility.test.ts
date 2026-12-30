import { afterEach, expect, it, vi } from "vitest";
import { chatGptStatus, DesktopUpdateRequired, isChatGptUsageLimitError } from "@/lib/desktop-chatgpt";

afterEach(() => vi.unstubAllGlobals());

it.each(["Command chatgpt_status not allowed by ACL", "Command chatgpt_status not found"])(
  "propose la mise à jour pour un pont incompatible : %s", async (message) => {
    vi.stubGlobal("__TAURI_INTERNALS__", { invoke: vi.fn().mockRejectedValue(message) });
    await expect(chatGptStatus()).rejects.toBeInstanceOf(DesktopUpdateRequired);
  },
);

it("ne confond pas un échec du stockage local avec une version incompatible", async () => {
  const error = new Error("Stockage inaccessible");
  vi.stubGlobal("__TAURI_INTERNALS__", { invoke: vi.fn().mockRejectedValue(error) });
  await expect(chatGptStatus()).rejects.toBe(error);
});

it("distingue le quota ChatGPT d’une session expirée ou d’un service indisponible", () => {
  expect(isChatGptUsageLimitError("Limite d'utilisation de ton abonnement ChatGPT atteinte.")).toBe(true);
  expect(isChatGptUsageLimitError("Session ChatGPT expirée. Reconnecte ton compte.")).toBe(false);
  expect(isChatGptUsageLimitError("Serveur Luna indisponible.")).toBe(false);
});

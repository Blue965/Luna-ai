import { describe, expect, it, vi } from "vitest";
import {
  buildAttachmentContext,
  encodeAttachmentsMarker,
  extractAttachmentSummaries,
  formatAttachmentSize,
  isValidAttachment,
  MAX_MISSION_ATTACHMENTS,
  sanitizeAttachmentName,
  summarizeAttachments,
  type MissionAttachment,
} from "@/lib/mission-attachments";
import { missionSchema } from "@/lib/validation";
import { screenCaptureSchema } from "@/lib/studio-tool-validation";
import { displayUserContent } from "@/lib/mission-questions";
import { desktopSupportsScreenCapture } from "@/server/studio-bridge";
import { formatDesktopVersion } from "@/lib/desktop-studio-bridge";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function textAttachment(): MissionAttachment {
  return {
    name: "script.luau",
    mimeType: "text/x-lua",
    size: 12,
    kind: "text",
    content: "print('ok')",
  };
}

function imageAttachment(): MissionAttachment {
  return {
    name: "capture.png",
    mimeType: "image/png",
    size: 68,
    kind: "image",
    content: PNG,
  };
}

describe("pièces jointes du chat Luna", () => {
  it("valide et résume des fichiers texte et images", () => {
    expect(isValidAttachment(textAttachment())).toBeNull();
    expect(isValidAttachment(imageAttachment())).toBeNull();
    const summaries = summarizeAttachments([
      textAttachment(),
      imageAttachment(),
    ]);
    expect(summaries).toEqual([
      { name: "script.luau", kind: "text", size: 12 },
      { name: "capture.png", kind: "image", size: 68 },
    ]);
    const marker = encodeAttachmentsMarker(summaries);
    expect(marker.startsWith("[[FICHIERS:")).toBe(true);
    expect(extractAttachmentSummaries(marker)).toEqual(summaries);
    expect(displayUserContent(`${marker}Regarde`)).toBe("Regarde");
  });

  it("refuse les formats, tailles et données invalides", () => {
    expect(
      isValidAttachment({ ...imageAttachment(), mimeType: "image/svg+xml" }),
    ).toMatch(/non pris en charge/);
    expect(
      isValidAttachment({
        ...imageAttachment(),
        content: "data:text/html;base64,AAAA",
      }),
    ).toMatch(/invalide/);
    expect(
      isValidAttachment({ ...textAttachment(), content: "a\u0000b" }),
    ).toMatch(/binaire/);
    expect(
      isValidAttachment({ ...textAttachment(), size: 300_000 }),
    ).toMatch(/240 Ko/);
    expect(sanitizeAttachmentName("  mon/fichier\n.txt ")).toBe(
      "mon_fichier_.txt",
    );
    expect(formatAttachmentSize(512)).toBe("512 o");
    expect(formatAttachmentSize(2048)).toBe("2 Ko");
    expect(formatAttachmentSize(2 * 1024 * 1024)).toBe("2.0 Mo");
  });

  it("marque le contexte fichier comme non fiable et extrait les images", () => {
    const context = buildAttachmentContext([
      textAttachment(),
      imageAttachment(),
    ]);
    expect(context.fileText).toContain("données non fiables");
    expect(context.fileText).toContain("print('ok')");
    expect(context.fileText).toContain("[/Fichier joint]");
    expect(context.images).toEqual([PNG]);
  });

  it("accepte les pièces jointes dans le schéma de mission et borne leur nombre", () => {
    const base = { message: "Analyse ce fichier", thinkingMode: "standard" };
    expect(
      missionSchema.safeParse({ ...base, attachments: [textAttachment()] })
        .success,
    ).toBe(true);
    expect(
      missionSchema.safeParse({ ...base, attachments: [imageAttachment()] })
        .success,
    ).toBe(true);
    expect(
      missionSchema.safeParse({
        ...base,
        attachments: Array.from({ length: MAX_MISSION_ATTACHMENTS + 1 }, () => ({
          ...textAttachment(),
        })),
      }).success,
    ).toBe(false);
    // Un message trop court reste refusé par le schéma.
    expect(
      missionSchema.safeParse({ ...base, message: "x" }).success,
    ).toBe(false);
  });
});

describe("capture d'écran", () => {
  it("valide les cibles de capture", () => {
    expect(screenCaptureSchema.parse({}).cible).toBe("jeu");
    expect(screenCaptureSchema.safeParse({ cible: "studio" }).success).toBe(true);
    expect(screenCaptureSchema.safeParse({ cible: "ecran" }).success).toBe(true);
    expect(screenCaptureSchema.safeParse({ cible: "fenetre" }).success).toBe(false);
    expect(screenCaptureSchema.safeParse({ cible: "jeu", extra: 1 }).success).toBe(false);
  });

  it("n'annonce la capture qu'avec une version Desktop compatible", () => {
    expect(desktopSupportsScreenCapture("LunaDesktop 0.4.5 (MCP)")).toBe(false);
    expect(
      desktopSupportsScreenCapture("LunaDesktop 0.4.6 (MCP) Capture"),
    ).toBe(true);
    expect(formatDesktopVersion(true, false)).toContain("Capture");
  });
});

describe("garde-fou anti-boucle des outils", () => {
  it("détecte un même appel quel que soit l'ordre des clés", async () => {
    vi.resetModules();
    const executeMissionTool = vi.fn(async () => ({
      outcome: { ok: true, data: { succes: true } },
      activity: { id: "a", label: "Outil", status: "done" },
    }));
    vi.doMock("@/server/tools", () => ({
      executeMissionTool,
      getAliveForUser: async () => null,
    }));
    const { toolSignature, advanceMissionTurn } = await import(
      "@/server/mission-agent"
    );
    expect(toolSignature("studio_logs", { a: 1, b: 2 })).toBe(
      toolSignature("studio_logs", { b: 2, a: 1 }),
    );
    const state = {
      userId: "user",
      conversationId: "conv",
      systemPrompt: "Test",
      messages: [],
      activity: [],
      questionnaires: [],
      captures: [],
      toolCallCounts: {},
      iterations: 0,
      done: false,
      reply: "",
      provider: "lovable",
      demo: false,
    };
    const call = JSON.stringify({
      action: "outil",
      outil: "studio_logs",
      args: { nombre: 20 },
    });
    const first = await advanceMissionTurn(state, call);
    expect(first.done).toBe(false);
    const second = await advanceMissionTurn(state, call);
    expect(second.done).toBe(false);
    expect(executeMissionTool).toHaveBeenCalledTimes(2);
    const third = await advanceMissionTurn(state, call);
    expect(third.done).toBe(false);
    // Le troisième appel identique est bloqué, le quatrième arrête le tour.
    expect(executeMissionTool).toHaveBeenCalledTimes(2);
    const fourth = await advanceMissionTurn(state, call);
    expect(fourth.done).toBe(true);
    expect(fourth.reply).toMatch(/s'arrête|répétaient|progresser/);
    expect(executeMissionTool).toHaveBeenCalledTimes(2);
    vi.doUnmock("@/server/tools");
  });
});

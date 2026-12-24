import { describe, expect, it } from "vitest";
import { LUNA_LESSON_MAX_LENGTH, LUNA_MAX_LESSONS } from "@/lib/types";
import {
  cleanLessonText,
  EMPTY_LUNA_LEARNING,
  learningPrompt,
  normalizeLearning,
} from "@/server/luna-learning";
import { preferencesSchema } from "@/lib/validation";
import { parsePreferences } from "@/server/preferences";
import { getSystemPrompt, MISSION_SYSTEM_PROMPT } from "@/server/prompts";

describe("Luna personalized learning", () => {
  it("cleans control characters and bounds lesson length", () => {
    const cleaned = cleanLessonText("  Utilise\ntoujours   task.wait\u0000 ");
    expect(cleaned).toBe("Utilise toujours task.wait");
    expect(cleanLessonText("a".repeat(500)).length).toBe(LUNA_LESSON_MAX_LENGTH);
  });

  it("normalizes corrupt stored learning without throwing", () => {
    expect(normalizeLearning(null)).toEqual(EMPTY_LUNA_LEARNING);
    expect(normalizeLearning("broken")).toEqual(EMPTY_LUNA_LEARNING);
    const normalized = normalizeLearning({
      lessons: [
        { text: "Réponds en français", createdAt: "not-a-date" },
        { text: "réponds en français" },
        { text: "ab" },
        null,
        { text: "Toujours utiliser task.wait" },
      ],
      useful: 12.9,
      notUseful: Number.NaN,
    });
    expect(normalized.lessons).toHaveLength(2);
    expect(normalized.lessons[0].text).toBe("Réponds en français");
    expect(Number.isNaN(Date.parse(normalized.lessons[0].createdAt))).toBe(false);
    expect(normalized.useful).toBe(12);
    expect(normalized.notUseful).toBe(0);
  });

  it("caps the number of stored lessons", () => {
    const lessons = Array.from({ length: LUNA_MAX_LESSONS + 5 }, (_, i) => ({
      text: `Consigne numéro ${i + 1}`,
    }));
    expect(normalizeLearning({ lessons }).lessons).toHaveLength(LUNA_MAX_LESSONS);
  });

  it("injects learned lessons into every assistant prompt with safety priority", () => {
    const learning = normalizeLearning({
      lessons: [{ text: "Explique toujours en 3 phrases." }],
    });
    const prompt = learningPrompt(learning);
    expect(prompt).toContain("Explique toujours en 3 phrases.");
    expect(prompt).toMatch(/ne les remplacent jamais/i);

    for (const assistant of ["mission", "atelier", "clinique"] as const) {
      const full = getSystemPrompt(assistant, "Bonjour", learning);
      expect(full).toContain("Explique toujours en 3 phrases.");
    }
    expect(learningPrompt(EMPTY_LUNA_LEARNING)).toBe("");
  });

  it("does not leak lessons into the raw base prompt", () => {
    const learning = normalizeLearning({
      lessons: [{ text: "Consigne test learning prompt" }],
    });
    expect(getSystemPrompt("mission", "", learning)).toContain(
      "Consigne test learning prompt",
    );
    expect(MISSION_SYSTEM_PROMPT).not.toContain("Consigne test learning prompt");
  });

  it("normalizes legacy preferences and preserves learning fields", () => {
    expect(parsePreferences("not json").lunaLearning).toEqual(EMPTY_LUNA_LEARNING);
    const parsed = parsePreferences(
      JSON.stringify({
        defaultLevel: "avance",
        lunaLearning: {
          lessons: [{ id: "l1", text: "Utilise task.wait", createdAt: "2026-01-01T00:00:00.000Z" }],
          useful: 3,
          notUseful: 1,
        },
      }),
    );
    expect(parsed.defaultLevel).toBe("avance");
    expect(parsed.lunaLearning?.lessons[0]).toMatchObject({
      id: "l1",
      text: "Utilise task.wait",
    });
    expect(parsed.lunaLearning?.useful).toBe(3);
  });

  it("keeps preferences API schema free of client-controlled learning", () => {
    const parsed = preferencesSchema.parse({
      defaultLevel: "debutant",
      defaultScriptType: "Script",
      defaultFocus: "general",
      detailLevel: "concis",
      reduceMotion: false,
      lunaLearning: { lessons: [{ text: "pirate" }] },
    });
    expect(parsed).not.toHaveProperty("lunaLearning");
  });
});

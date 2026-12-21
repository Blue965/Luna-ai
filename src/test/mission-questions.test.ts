import { describe, expect, it } from "vitest";
import {
  createQuestionnaire,
  decodeAnswersMarker,
  decodeQuestionnaireMarker,
  displayUserContent,
  encodeAnswersMarker,
  encodeQuestionnaireMarker,
  extractAnswerPayloads,
  extractQuestionnaires,
  formatAnswersText,
  parseAnswers,
  stripMissionMarkers,
  type MissionAnswers,
} from "@/lib/mission-questions";
import { missionSchema } from "@/lib/validation";

describe("question mode", () => {
  it("validates and normalizes a questionnaire", () => {
    const result = createQuestionnaire({
      titre: "  Style du jeu  ",
      questions: [
        {
          question: "Quel univers veux-tu ?",
          options: ["Aventure", "Course", "Aventure"],
          multiple: true,
          autre: true,
        },
        {
          question: "Combien de joueurs ?",
          options: ["Solo", "Multijoueur"],
        },
      ],
    });
    expect("questionnaire" in result).toBe(true);
    if (!("questionnaire" in result)) return;
    expect(result.questionnaire.title).toBe("Style du jeu");
    expect(result.questionnaire.id).toMatch(/^q-/);
    expect(result.questionnaire.questions[0]).toMatchObject({
      id: "q1",
      question: "Quel univers veux-tu ?",
      options: ["Aventure", "Course"],
      multiple: true,
      autre: true,
    });
    expect(result.questionnaire.questions[1]).toMatchObject({
      multiple: false,
      autre: false,
    });
  });

  it("rejects incomplete or oversized questionnaires", () => {
    expect(createQuestionnaire({ questions: [] })).toEqual({
      error: "poser_questions exige au moins 1 question.",
    });
    expect(
      createQuestionnaire({
        questions: [{ question: "Ok", options: ["A", "B"] }],
      }),
    ).toEqual({
      error: "La question 1 est trop courte (4 caractères minimum).",
    });
    expect(
      createQuestionnaire({
        questions: [{ question: "Quel style ?", options: ["Un seul"] }],
      }),
    ).toEqual({
      error: "La question 1 doit proposer au moins 2 options distinctes.",
    });
    expect(
      createQuestionnaire({
        questions: Array.from({ length: 5 }, (_, index) => ({
          question: `Question ${index + 1} ?`,
          options: ["A", "B"],
        })),
      }),
    ).toEqual({ error: "Maximum 4 questions par questionnaire." });
  });

  it("round-trips questionnaire and answer markers through persisted messages", () => {
    const created = createQuestionnaire({
      titre: "Gameplay",
      questions: [
        {
          question: "Quelles récompenses ?",
          options: ["XP", "Coins", "Bonus"],
          multiple: true,
          autre: true,
        },
      ],
    });
    if (!("questionnaire" in created)) throw new Error("questionnaire");
    const questionnaire = created.questionnaire;
    const reply = `Voici quelques précisions.\n\n${encodeQuestionnaireMarker(questionnaire)}`;
    expect(extractQuestionnaires(reply)).toEqual([questionnaire]);
    const marker = encodeQuestionnaireMarker(questionnaire);
    expect(
      decodeQuestionnaireMarker(marker.slice("[[QUESTIONS:".length, -2)),
    ).toEqual(questionnaire);
    expect(stripMissionMarkers(reply)).toBe("Voici quelques précisions.");

    const answers: MissionAnswers = {
      questionnaireId: questionnaire.id,
      answers: [
        { questionId: "q1", selected: [0, 2], other: "  des badges  " },
      ],
    };
    const userContent = `${encodeAnswersMarker(answers)}\n${formatAnswersText(questionnaire, answers)}`;
    expect(extractAnswerPayloads(userContent)).toEqual([
      {
        questionnaireId: questionnaire.id,
        answers: [{ questionId: "q1", selected: [0, 2], other: "des badges" }],
      },
    ]);
    expect(displayUserContent(userContent)).toContain(
      "Quelles récompenses ? → XP, Bonus, Autre : des badges",
    );
    expect(displayUserContent(userContent)).not.toContain("[[REPONSES:");
    expect(stripMissionMarkers(userContent)).not.toContain("[[REPONSES:");
  });

  it("rejects corrupted markers and normalizes untrusted answers", () => {
    expect(decodeQuestionnaireMarker("pas-du-json")).toBeNull();
    expect(parseAnswers({ questionnaireId: "", answers: [] })).toBeNull();
    expect(
      parseAnswers({
        questionnaireId: "q-1",
        answers: [
          { questionId: "q1", selected: [2, 2, -1, 9], other: "  libre  " },
          { questionId: "", selected: [0] },
        ],
      }),
    ).toEqual({
      questionnaireId: "q-1",
      answers: [{ questionId: "q1", selected: [2], other: "libre" }],
    });
    expect(decodeAnswersMarker("")).toBeNull();
  });

  it("carries question mode and structured answers through the mission schema", () => {
    expect(missionSchema.parse({ message: "Bonjour Luna" }).questionMode).toBe(
      false,
    );
    const parsed = missionSchema.parse({
      message: "Voici mes réponses",
      questionMode: true,
      answers: {
        questionnaireId: "q-1",
        answers: [{ questionId: "q1", selected: [0, 2], other: "Badges" }],
      },
    });
    expect(parsed.questionMode).toBe(true);
    expect(parsed.answers?.answers[0]?.selected).toEqual([0, 2]);
    expect(
      missionSchema.safeParse({
        message: "Bonjour Luna",
        answers: { questionnaireId: "q-1", answers: [] },
      }).success,
    ).toBe(false);
    expect(
      missionSchema.safeParse({
        message: "Bonjour Luna",
        questionMode: "oui",
      }).success,
    ).toBe(false);
  });
});

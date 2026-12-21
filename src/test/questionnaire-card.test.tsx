import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QuestionnaireCard } from "@/components/luna/questionnaire-card";
import type {
  MissionAnswers,
  MissionQuestionnaire,
} from "@/lib/mission-questions";

const questionnaire: MissionQuestionnaire = {
  id: "q-test",
  title: "Style du jeu",
  questions: [
    {
      id: "q1",
      question: "Quelles récompenses ?",
      options: ["XP", "Coins", "Badges"],
      multiple: true,
      autre: true,
    },
    {
      id: "q2",
      question: "Quel rythme ?",
      options: ["Rapide", "Posé"],
      multiple: false,
      autre: false,
    },
  ],
};

describe("QuestionnaireCard", () => {
  it("lets the user check answers and submit them to Luna", () => {
    const onSubmit = vi.fn<(answers: MissionAnswers) => void>();
    render(
      <QuestionnaireCard questionnaire={questionnaire} onSubmit={onSubmit} />,
    );

    expect(screen.getByText("2 questions")).toBeInTheDocument();
    const submit = screen.getByRole("button", { name: "Répondre à Luna" });
    expect(submit).toBeDisabled();

    fireEvent.click(screen.getByRole("checkbox", { name: "XP" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Badges" }));
    fireEvent.click(screen.getByRole("radio", { name: "Posé" }));
    fireEvent.change(
      screen.getByRole("textbox", {
        name: "Autre réponse pour : Quelles récompenses ?",
      }),
      { target: { value: "Des surprises" } },
    );
    expect(submit).toBeEnabled();
    fireEvent.click(submit);

    expect(onSubmit).toHaveBeenCalledWith({
      questionnaireId: "q-test",
      answers: [
        { questionId: "q1", selected: [0, 2], other: "Des surprises" },
        { questionId: "q2", selected: [1] },
      ],
    });
  });

  it("keeps the submitted answers readable in history", () => {
    const answers: MissionAnswers = {
      questionnaireId: "q-test",
      answers: [
        { questionId: "q1", selected: [1], other: "Bonus caché" },
        { questionId: "q2", selected: [0] },
      ],
    };
    render(
      <QuestionnaireCard
        questionnaire={questionnaire}
        answers={answers}
        onSubmit={() => undefined}
      />,
    );
    expect(screen.getByText("Répondu")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Répondre à Luna" }),
    ).toBeNull();
    expect(screen.getByText("Coins")).toBeInTheDocument();
    expect(screen.getByText("Rapide")).toBeInTheDocument();
    expect(screen.getByText("Bonus caché")).toBeInTheDocument();
  });
});

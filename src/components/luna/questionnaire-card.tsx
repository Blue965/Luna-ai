/**
 * Questionnaire interactif posé par Luna dans le chat.
 *
 * L'utilisateur coche une ou plusieurs réponses (cases à cocher ou choix
 * unique), peut compléter une réponse libre puis envoie ses choix. Une fois
 * répondu, la carte reste lisible avec les réponses transmises.
 */
import { useMemo, useState } from "react";
import { Check, CheckCircle2, ListChecks, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type {
  MissionAnswers,
  MissionQuestion,
  MissionQuestionAnswer,
  MissionQuestionnaire,
} from "@/lib/mission-questions";

export interface QuestionnaireCardProps {
  questionnaire: MissionQuestionnaire;
  /** Réponses déjà envoyées pour ce questionnaire (restaurées à l'historique). */
  answers?: MissionAnswers;
  disabled?: boolean;
  onSubmit: (answers: MissionAnswers) => void;
}

function initialSelected(
  questionnaire: MissionQuestionnaire,
  answers?: MissionAnswers,
): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const question of questionnaire.questions) {
    const entry = answers?.answers.find(
      (item) => item.questionId === question.id,
    );
    out[question.id] = entry ? [...entry.selected] : [];
  }
  return out;
}

function initialOther(
  questionnaire: MissionQuestionnaire,
  answers?: MissionAnswers,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const question of questionnaire.questions) {
    const entry = answers?.answers.find(
      (item) => item.questionId === question.id,
    );
    out[question.id] = entry?.other ?? "";
  }
  return out;
}

export function QuestionnaireCard({
  questionnaire,
  answers,
  disabled = false,
  onSubmit,
}: QuestionnaireCardProps) {
  const answered = answers != null;
  const [selected, setSelected] = useState<Record<string, number[]>>(() =>
    initialSelected(questionnaire, answers),
  );
  const [other, setOther] = useState<Record<string, string>>(() =>
    initialOther(questionnaire, answers),
  );

  const answerFor = (questionId: string) =>
    answers?.answers.find((item) => item.questionId === questionId);

  const payload = useMemo<MissionAnswers>(
    () => ({
      questionnaireId: questionnaire.id,
      answers: questionnaire.questions.map(
        (question): MissionQuestionAnswer => {
          const text = other[question.id]?.trim() ?? "";
          const entry: MissionQuestionAnswer = {
            questionId: question.id,
            selected: [...(selected[question.id] ?? [])].sort((a, b) => a - b),
          };
          if (text) entry.other = text;
          return entry;
        },
      ),
    }),
    [other, questionnaire, selected],
  );

  const hasAnswer = questionnaire.questions.some(
    (question) =>
      (selected[question.id]?.length ?? 0) > 0 ||
      (other[question.id]?.trim() ?? "").length > 0,
  );

  const toggleOption = (question: MissionQuestion, index: number) => {
    if (disabled) return;
    setSelected((previous) => {
      const current = previous[question.id] ?? [];
      const next = question.multiple
        ? current.includes(index)
          ? current.filter((item) => item !== index)
          : [...current, index].sort((a, b) => a - b)
        : current.length === 1 && current[0] === index
          ? []
          : [index];
      return { ...previous, [question.id]: next };
    });
  };

  return (
    <div
      className={cn(
        "mt-3 overflow-hidden rounded-xl border bg-zinc-950/60",
        answered
          ? "border-emerald-500/25"
          : "border-violet-500/30 bg-violet-500/[0.03]",
      )}
      aria-label={`Questionnaire : ${questionnaire.title}`}
    >
      <div className="flex items-center gap-2.5 border-b border-zinc-800/80 px-4 py-3">
        <span
          className={cn(
            "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
            answered
              ? "border-emerald-500/30 bg-emerald-500/10"
              : "border-violet-500/30 bg-violet-500/10",
          )}
        >
          {answered ? (
            <CheckCircle2
              className="h-3.5 w-3.5 text-emerald-400"
              aria-hidden="true"
            />
          ) : (
            <ListChecks
              className="h-3.5 w-3.5 text-violet-300"
              aria-hidden="true"
            />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold text-zinc-100">
            {questionnaire.title}
          </p>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            {answered
              ? "Réponses envoyées à Luna"
              : "Coche tes réponses puis envoie-les à Luna"}
          </p>
        </div>
        <span
          className={cn(
            "shrink-0 rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium",
            answered
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-violet-500/35 bg-violet-500/10 text-violet-200",
          )}
        >
          {answered
            ? "Répondu"
            : `${questionnaire.questions.length} question${questionnaire.questions.length > 1 ? "s" : ""}`}
        </span>
      </div>

      <div className="space-y-3.5 px-4 py-3">
        {questionnaire.questions.map((question, questionIndex) => {
          const entry = answerFor(question.id);
          const picked = answered
            ? (entry?.selected ?? [])
            : (selected[question.id] ?? []);
          const otherText = answered
            ? (entry?.other ?? "")
            : (other[question.id] ?? "");

          return (
            <fieldset key={question.id} className="min-w-0 space-y-1.5">
              <legend className="text-[12.5px] font-medium leading-snug text-zinc-200">
                <span className="mr-1.5 font-mono text-[10.5px] text-zinc-600">
                  {questionIndex + 1}.
                </span>
                {question.question}
                <span className="ml-1.5 text-[10.5px] font-normal text-zinc-500">
                  {question.multiple ? "plusieurs choix" : "un seul choix"}
                </span>
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {question.options.map((option, optionIndex) => {
                  const checked = picked.includes(optionIndex);
                  const optionBody = (
                    <>
                      <span
                        className={cn(
                          "flex h-4 w-4 shrink-0 items-center justify-center border text-white",
                          question.multiple ? "rounded-[4px]" : "rounded-full",
                          checked
                            ? "border-violet-400 bg-violet-500"
                            : "border-zinc-600 bg-zinc-950",
                        )}
                        aria-hidden="true"
                      >
                        {checked ? (
                          <Check className="h-3 w-3" strokeWidth={3} />
                        ) : null}
                      </span>
                      <span className="min-w-0 break-words text-left">
                        {option}
                      </span>
                    </>
                  );
                  const optionClass = cn(
                    "inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[12px] leading-snug transition-colors",
                    checked
                      ? "border-violet-500/50 bg-violet-500/15 text-violet-100"
                      : "border-zinc-800 bg-zinc-900/40 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200",
                  );
                  if (answered)
                    return (
                      <span key={optionIndex} className={optionClass}>
                        {optionBody}
                      </span>
                    );
                  return (
                    <label
                      key={optionIndex}
                      className={cn(
                        optionClass,
                        "cursor-pointer focus-within:ring-1 focus-within:ring-violet-400/60",
                        disabled && "cursor-not-allowed opacity-60",
                      )}
                    >
                      <input
                        type={question.multiple ? "checkbox" : "radio"}
                        name={`${questionnaire.id}-${question.id}`}
                        checked={checked}
                        onChange={() => toggleOption(question, optionIndex)}
                        disabled={disabled}
                        className="sr-only"
                      />
                      {optionBody}
                    </label>
                  );
                })}
              </div>
              {question.autre ? (
                answered ? (
                  otherText ? (
                    <p className="rounded-md border border-zinc-800 bg-zinc-900/40 px-2.5 py-1.5 text-[12px] text-zinc-300">
                      <span className="text-zinc-500">Autre : </span>
                      {otherText}
                    </p>
                  ) : null
                ) : (
                  <Input
                    value={other[question.id] ?? ""}
                    onChange={(event) =>
                      setOther((previous) => ({
                        ...previous,
                        [question.id]: event.target.value.slice(0, 160),
                      }))
                    }
                    disabled={disabled}
                    placeholder="Autre réponse (facultatif)"
                    maxLength={160}
                    aria-label={`Autre réponse pour : ${question.question}`}
                    className="h-8 border-zinc-800 bg-zinc-950/70 text-[12px] text-zinc-200 placeholder:text-zinc-600 focus-visible:ring-violet-500/50"
                  />
                )
              ) : null}
            </fieldset>
          );
        })}
      </div>

      {answered ? (
        <div className="flex items-center gap-1.5 border-t border-zinc-800/80 bg-zinc-950/40 px-4 py-2 text-[11px] text-emerald-400/90">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          Réponses transmises
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 bg-zinc-950/40 px-4 py-2.5">
          <p className="text-[11px] text-zinc-500">
            Tes choix sont envoyés à Luna pour la suite.
          </p>
          <Button
            type="button"
            size="sm"
            disabled={disabled || !hasAnswer}
            onClick={() => onSubmit(payload)}
            className="h-8 shrink-0 gap-1.5 bg-violet-600 text-[12px] font-medium text-white hover:bg-violet-500"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            Répondre à Luna
          </Button>
        </div>
      )}
    </div>
  );
}

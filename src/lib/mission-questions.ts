/**
 * Mode Questions de l'Agent Luna.
 *
 * L'agent pose un questionnaire à choix (cases à cocher) ; chaque question et
 * ses options sont encodées dans un marqueur de message `[[QUESTIONS:…]]`,
 * persisté avec la réponse, donc restaurable au rechargement sans table dédiée.
 * Les réponses de l'utilisateur sont encodées dans `[[REPONSES:…]]` en tête de
 * son message, avec un résumé lisible envoyé au modèle.
 */

export interface MissionQuestion {
  id: string;
  question: string;
  options: string[];
  /** Plusieurs réponses possibles (cases à cocher) sinon une seule. */
  multiple: boolean;
  /** Champ « Autre réponse » facultatif. */
  autre: boolean;
}

export interface MissionQuestionnaire {
  id: string;
  title: string;
  questions: MissionQuestion[];
}

export interface MissionQuestionAnswer {
  questionId: string;
  /** Index des options cochées dans `MissionQuestion.options`. */
  selected: number[];
  other?: string;
}

export interface MissionAnswers {
  questionnaireId: string;
  answers: MissionQuestionAnswer[];
}

const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 5;
const MAX_TITLE = 90;
const MAX_QUESTION = 120;
const MAX_OPTION = 60;
const MAX_OTHER = 160;
const MAX_MARKER_LENGTH = 14_000;

function newId(): string {
  return `q-${globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}`;
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string"
    ? value.replace(/\s+/g, " ").trim().slice(0, max)
    : "";
}

function parseQuestion(
  value: unknown,
  minQuestionLength: number,
): MissionQuestion | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  const id = cleanText(data.id, 16);
  const question = cleanText(data.question, MAX_QUESTION);
  const options = Array.isArray(data.options)
    ? Array.from(
        new Set(
          data.options
            .map((option) => cleanText(option, MAX_OPTION))
            .filter((option) => option.length > 0),
        ),
      ).slice(0, MAX_OPTIONS)
    : [];
  if (!id || question.length < minQuestionLength || options.length < 2)
    return null;
  return {
    id,
    question,
    options,
    multiple: data.multiple === true,
    autre: data.autre === true,
  };
}

/** Revalide un questionnaire non fiable (marqueur persisté ou sortie d'outil). */
export function parseQuestionnaire(
  value: unknown,
): MissionQuestionnaire | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  if (typeof data.id !== "string" || !data.id.trim()) return null;
  if (!Array.isArray(data.questions)) return null;
  const questions: MissionQuestion[] = [];
  for (const item of data.questions.slice(0, MAX_QUESTIONS)) {
    const parsed = parseQuestion(item, 2);
    if (parsed) questions.push(parsed);
  }
  if (questions.length === 0) return null;
  return {
    id: data.id.slice(0, 80),
    title: cleanText(data.title, MAX_TITLE) || "Quelques précisions",
    questions,
  };
}

/** Revalide des réponses non fiables (marqueur persisté). */
export function parseAnswers(value: unknown): MissionAnswers | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  if (typeof data.questionnaireId !== "string" || !data.questionnaireId.trim())
    return null;
  if (!Array.isArray(data.answers)) return null;
  const answers: MissionQuestionAnswer[] = [];
  for (const item of data.answers.slice(0, MAX_QUESTIONS)) {
    if (!item || typeof item !== "object") continue;
    const entry = item as Record<string, unknown>;
    const questionId = cleanText(entry.questionId, 16);
    if (!questionId) continue;
    const selected = Array.isArray(entry.selected)
      ? Array.from(
          new Set(
            entry.selected.filter(
              (index): index is number =>
                typeof index === "number" &&
                Number.isInteger(index) &&
                index >= 0 &&
                index < MAX_OPTIONS,
            ),
          ),
        ).slice(0, MAX_OPTIONS)
      : [];
    const other = cleanText(entry.other, MAX_OTHER);
    answers.push({ questionId, selected, ...(other ? { other } : {}) });
  }
  if (answers.length === 0) return null;
  return { questionnaireId: data.questionnaireId.slice(0, 80), answers };
}

/** Valide et normalise les args de l'outil `poser_questions`. */
export function createQuestionnaire(
  raw: unknown,
): { questionnaire: MissionQuestionnaire } | { error: string } {
  const input = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const title = cleanText(input.titre, MAX_TITLE) || "Quelques précisions";
  if (!Array.isArray(input.questions) || input.questions.length === 0) {
    return { error: "poser_questions exige au moins 1 question." };
  }
  if (input.questions.length > MAX_QUESTIONS) {
    return { error: `Maximum ${MAX_QUESTIONS} questions par questionnaire.` };
  }
  const questions: MissionQuestion[] = [];
  for (let i = 0; i < input.questions.length; i++) {
    const item = (
      input.questions[i] && typeof input.questions[i] === "object"
        ? input.questions[i]
        : {}
    ) as Record<string, unknown>;
    const question = cleanText(item.question, MAX_QUESTION);
    if (question.length < 4) {
      return {
        error: `La question ${i + 1} est trop courte (4 caractères minimum).`,
      };
    }
    const rawOptions = Array.isArray(item.options) ? item.options : [];
    const options = Array.from(
      new Set(
        rawOptions
          .map((option) => cleanText(option, MAX_OPTION))
          .filter((option) => option.length > 0),
      ),
    ).slice(0, MAX_OPTIONS);
    if (options.length < 2) {
      return {
        error: `La question ${i + 1} doit proposer au moins 2 options distinctes.`,
      };
    }
    questions.push({
      id: `q${i + 1}`,
      question,
      options,
      multiple: item.multiple === true,
      autre: item.autre === true,
    });
  }
  return { questionnaire: { id: newId(), title, questions } };
}

/* ------------------------------------------------------------------ */
/* Marqueurs persistés                                                 */
/* ------------------------------------------------------------------ */

export function encodeQuestionnaireMarker(
  questionnaire: MissionQuestionnaire,
): string {
  return `[[QUESTIONS:${encodeURIComponent(JSON.stringify(questionnaire))}]]`;
}

export function encodeAnswersMarker(answers: MissionAnswers): string {
  return `[[REPONSES:${encodeURIComponent(JSON.stringify(answers))}]]`;
}

function decodeMarkerJson(raw: string): unknown {
  if (!raw || raw.length > MAX_MARKER_LENGTH) return null;
  try {
    return JSON.parse(decodeURIComponent(raw)) as unknown;
  } catch {
    return null;
  }
}

/** Décode et revalide un marqueur de questionnaire (contenu non fiable). */
export function decodeQuestionnaireMarker(
  raw: string,
): MissionQuestionnaire | null {
  return parseQuestionnaire(decodeMarkerJson(raw));
}

/** Décode et revalide un marqueur de réponses. */
export function decodeAnswersMarker(raw: string): MissionAnswers | null {
  return parseAnswers(decodeMarkerJson(raw));
}

const QUESTIONS_REGEX = /\[\[QUESTIONS:([^\]]+)\]\]/gi;
const ANSWERS_REGEX = /\[\[REPONSES:([^\]]+)\]\]/gi;
const ALL_MARKERS_REGEX = /\[\[(?:PLAN|GAME|QUESTIONS|REPONSES|FICHIERS):[^\]]+\]\]/gi;

export function extractQuestionnaires(content: string): MissionQuestionnaire[] {
  const out: MissionQuestionnaire[] = [];
  for (const match of content.matchAll(QUESTIONS_REGEX)) {
    const questionnaire = decodeQuestionnaireMarker(match[1] ?? "");
    if (questionnaire) out.push(questionnaire);
  }
  return out;
}

export function extractAnswerPayloads(content: string): MissionAnswers[] {
  const out: MissionAnswers[] = [];
  for (const match of content.matchAll(ANSWERS_REGEX)) {
    const answers = decodeAnswersMarker(match[1] ?? "");
    if (answers) out.push(answers);
  }
  return out;
}

/** Retire tous les marqueurs internes (pour l'historique envoyé au modèle). */
export function stripMissionMarkers(content: string): string {
  return content.replace(ALL_MARKERS_REGEX, "").trim();
}

/** Texte lisible d'un message utilisateur (sans les marqueurs internes). */
export function displayUserContent(content: string): string {
  return content.replace(ALL_MARKERS_REGEX, "").trim();
}

/** Résumé français des réponses, envoyé à Luna comme message utilisateur. */
export function formatAnswersText(
  questionnaire: MissionQuestionnaire,
  answers: MissionAnswers,
): string {
  const lines = [`Voici mes réponses pour « ${questionnaire.title} » :`];
  for (const question of questionnaire.questions) {
    const entry = answers.answers.find(
      (answer) => answer.questionId === question.id,
    );
    const labels = (entry?.selected ?? [])
      .map((index) => question.options[index])
      .filter((label): label is string => typeof label === "string");
    const other = entry?.other?.trim();
    if (other) labels.push(`Autre : ${other}`);
    lines.push(
      `- ${question.question} → ${labels.length > 0 ? labels.join(", ") : "Sans réponse"}`,
    );
  }
  return lines.join("\n");
}

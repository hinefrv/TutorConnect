import { lessonRequest } from "./lesson-api";

export type StudyKind = "QUIZ" | "FLASHCARDS" | "MINDMAP";
export type QuestionType = "CHOICE" | "TRUE_FALSE" | "OPEN";
export type Grade = "again" | "hard" | "good" | "easy";

export const KIND_NAMES: Record<StudyKind, string> = { QUIZ: "Quiz", FLASHCARDS: "Flashcard", MINDMAP: "Sơ đồ tư duy" };

export type Evidence = { source: string; where: string; quote: string };
export type MindNode = { label: string; evidence?: Evidence; children: MindNode[] };

export type StudyOverview = {
  mode: "LEARNER" | "TUTOR";
  learner: { id: string; fullName: string } | null;
  sources: Array<{
    key: string;
    kind: "TRANSCRIPT" | "JOURNAL" | "NOTE" | "DOCUMENT";
    title: string;
    date: string;
    bookingId: string | null;
    fileId: string | null;
    aiAllowed: boolean;
  }>;
  topics: Array<{ id: string; title: string; course: string; percent: number | null }>;
  sets: Array<{ id: string; kind: StudyKind; title: string; createdAt: string; lastScore: { score: number; maxScore: number } | null }>;
  analytics: {
    quizAccuracy: number | null;
    quizzesAnswered: number;
    cardsDue: number;
    assignments: { total: number; overdue: number; waiting: number; graded: number };
    priorities: Array<{ kind: string; title: string; reason: string; link: string }>;
    plan: Array<{ date: string; tasks: Array<{ title: string; reason: string; link: string }> }>;
    topics: Array<{ id: string; title: string; percent: number | null }>;
  } | null;
  /** Null when usable, else why not. */
  features: Record<"study_chat" | "quiz" | "flashcards" | "mindmap" | "plan_explain", "disabled" | "not_configured" | null>;
};

export type SearchResult = {
  passages: Array<{ key: string; kind: string; title: string; text: string; where: string; bookingId: string | null; linkId: string | null }>;
  degraded: boolean;
  withheld: number;
};

export type StudySet = {
  id: string;
  kind: StudyKind;
  title: string;
  createdAt: string;
  reused?: boolean;
  content: {
    requested?: number;
    questions?: Array<{ type: QuestionType; prompt: string; options: string[] }>;
    cards?: Array<{ type: string; front: string; back: string; evidence: Evidence }>;
    branches?: MindNode[];
  };
  reviews: Array<{ card: number; dueAt: string; reps: number }>;
};

export type QuizResult = {
  score: number;
  maxScore: number;
  results: Array<{ given: number | string | null; correct: boolean | null; answer: number | null; sampleAnswer: string; explanation: string; evidence: Evidence }>;
};

export type GenerateInput = {
  kind: StudyKind;
  learnerId?: string;
  bookingIds?: string[];
  fileIds?: string[];
  topicId?: string;
  weak?: boolean;
  count?: number;
  difficulty?: "easy" | "medium" | "hard";
  types?: QuestionType[];
};

const post = (body: object): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export const searchStudy = (q: string, learnerId?: string) =>
  lessonRequest<SearchResult>(`/study/search?q=${encodeURIComponent(q)}${learnerId ? `&learnerId=${learnerId}` : ""}`);
export const generateSet = (input: GenerateInput) => lessonRequest<StudySet>("/study/sets", post(input));
export const answerQuiz = (id: string, answers: unknown[]) => lessonRequest<QuizResult>(`/study/sets/${id}/attempts`, post({ answers }));
export const reviewCard = (id: string, card: number, grade: Grade) =>
  lessonRequest<{ card: number; dueAt: string; intervalDays: number }>(`/study/sets/${id}/cards/${card}`, post({ grade }));
export const removeSet = (id: string) => lessonRequest(`/study/sets/${id}`, { method: "DELETE" });
export const toQuestionBank = (id: string) => lessonRequest<{ added: number }>(`/study/sets/${id}/question-bank`, post({}));
export const explainPlan = (learnerId?: string) =>
  lessonRequest<{ summary: string; suggestions: string[] }>("/study/plan/explain", post({ learnerId }));

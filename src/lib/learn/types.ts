// Learn: shapes shared by the pages, the actions and the tutor. Safe for both
// server and client.
import { z } from "zod";

export type LearnSubject = {
  id: string;
  name: string;
  emoji: string;
  position: number;
};

export type CourseStatus = "new" | "building" | "ready" | "failed";

export type LearnCourse = {
  id: string;
  subject_id: string;
  document_id: string | null;
  title: string;
  goal: string;
  instructions: string;
  minutes_per_day: number;
  weekdays: number[];
  start_on: string;
  status: CourseStatus;
  error: string;
  summary: string;
  created_at: string;
};

export type LessonKind = "lesson" | "review" | "practice";

// A lesson without its (large) content
export type LessonRow = {
  id: string;
  course_id: string;
  kind: LessonKind;
  position: number;
  title: string;
  focus: string;
  page_from: number | null;
  page_to: number | null;
  scheduled_on: string | null;
  plan_item_id: string | null;
  score: number | null;
  completed_at: string | null;
  // Ticked off on the Plan task, even if the practice wasn't checked
  done: boolean;
  prepared: boolean;
};

// ---------------------------------------------------------------------------
// What the tutor writes for one lesson
// ---------------------------------------------------------------------------
export const Question = z.object({
  kind: z
    .enum(["choice", "short", "write"])
    .describe(
      "choice: pick one option. short: a word or short phrase with one right answer. write: a sentence or more, marked by the tutor (use for speaking/writing practice).",
    ),
  prompt: z.string().describe("The question or task, in full"),
  options: z.array(z.string()).describe("For choice: 3-4 options. Otherwise empty."),
  answer: z
    .string()
    .describe("For choice: the exact text of the right option. For short: the expected answer. For write: a model answer."),
  explanation: z.string().describe("One or two sentences on why, shown after answering"),
});
export type Question = z.infer<typeof Question>;

export const LessonContent = z.object({
  intro: z.string().describe("Two sentences: what today is about and why it matters for their goal"),
  sections: z
    .array(
      z.object({
        heading: z.string(),
        body: z.string().describe("The teaching, in Markdown: short paragraphs, lists, bold for the key idea"),
        examples: z.array(
          z.object({
            text: z.string().describe("An example sentence, sum or case"),
            note: z.string().describe("What it shows; may be empty"),
          }),
        ),
      }),
    )
    .describe("2-4 short sections that teach the lesson step by step"),
  keyPoints: z.array(z.string()).describe("3-5 things to remember"),
  practice: z.array(Question).describe("The practice questions"),
});
export type LessonContent = z.infer<typeof LessonContent>;

export type QuestionResult = {
  correct: boolean;
  // Partly right answers to "write" questions
  partial?: boolean;
  feedback: string;
  better?: string;
};

export type LessonResults = {
  items: QuestionResult[];
  summary: string;
  weakPoints: string[];
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------
export const WEEKDAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
export const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const lessonHref = (id: string) => `/learn/lesson/${id}`;
export const courseHref = (id: string) => `/learn/${id}`;

export function pagesText(lesson: Pick<LessonRow, "page_from" | "page_to">, chunked: boolean) {
  if (!lesson.page_from) return "";
  const word = chunked ? "Part" : "Page";
  return lesson.page_to && lesson.page_to !== lesson.page_from
    ? `${word}s ${lesson.page_from}–${lesson.page_to}`
    : `${word} ${lesson.page_from}`;
}

export function courseProgress(lessons: LessonRow[]) {
  const planned = lessons.filter((l) => l.kind !== "practice");
  const done = planned.filter((l) => l.done).length;
  const scores = lessons.filter((l) => l.score !== null).map((l) => l.score as number);
  return {
    total: planned.length,
    done,
    percent: planned.length ? Math.round((done / planned.length) * 100) : 0,
    average: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
  };
}

// "Today", "Tomorrow", or a short weekday and date
export function dayLabel(date: string, today: string) {
  if (date === today) return "Today";
  const d = new Date(`${date}T00:00:00Z`);
  const t = new Date(`${today}T00:00:00Z`);
  const diff = Math.round((d.getTime() - t.getTime()) / 86_400_000);
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  return d.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    ...(date.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}),
  });
}

// The next lesson still to do, and when
export function nextLesson(lessons: LessonRow[]) {
  return lessons
    .filter((l) => !l.done && l.kind !== "practice" && l.scheduled_on)
    .sort((a, b) => (a.scheduled_on! < b.scheduled_on! ? -1 : a.scheduled_on! > b.scheduled_on! ? 1 : a.position - b.position))[0];
}

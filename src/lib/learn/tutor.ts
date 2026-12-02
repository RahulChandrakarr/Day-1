import "server-only";
import { generateText, Output, type ModelMessage } from "ai";
import { z } from "zod";
import { answerModel, answerProviderOptions } from "@/lib/ai/models";
import {
  LessonContent,
  type LearnCourse,
  type LessonResults,
  type LessonRow,
  type Question,
  type QuestionResult,
} from "./types";

// The tutor: reads a course's file, plans its lessons, writes each lesson,
// marks the practice and reshapes the plan when asked.

// How much of the file the planner sees at once (~45k tokens)
const OUTLINE_BUDGET = 180_000;
// How much of the file one lesson is written from
const LESSON_BUDGET = 40_000;
export const MAX_LESSONS = 150;

export type SourceFile = { bytes: Uint8Array; mime: string; name: string };

export type PlannedLesson = {
  kind: "lesson" | "review";
  title: string;
  focus: string;
  pageFrom: number;
  pageTo: number;
};

const Planned = z.object({
  kind: z.enum(["lesson", "review"]),
  title: z.string().describe("Short, specific title, e.g. 'Present perfect: have + past participle'"),
  focus: z
    .string()
    .describe("What this lesson covers and what they should be able to do after it, 1-3 sentences"),
  pageFrom: z.number().int().describe("First page/part of the file it teaches from; 0 if none"),
  pageTo: z.number().int().describe("Last page/part; 0 if none"),
});

const Outline = z.object({
  title: z.string().describe("A short name for the course, under 60 characters"),
  summary: z
    .string()
    .describe("2-3 sentences: what the file covers and how the plan is laid out, spoken to the learner"),
  lessons: z.array(Planned),
});

const teacher = (course: Pick<LearnCourse, "goal" | "instructions" | "minutes_per_day">) =>
  [
    "You are a patient, expert private tutor inside Day One, a personal app. You teach one learner from their own material.",
    course.goal && `Their goal: ${course.goal}`,
    course.instructions && `How they want to be taught: ${course.instructions}`,
    `They study about ${course.minutes_per_day} minutes a day.`,
  ]
    .filter(Boolean)
    .join("\n");

// The file's pages, marked with their numbers and cut to fit a budget
function marked(pages: string[], from = 1, to = pages.length, budget = OUTLINE_BUDGET, word = "Page") {
  const slice = pages.slice(from - 1, to);
  const each = Math.max(400, Math.floor(budget / Math.max(1, slice.length)));
  return slice
    .map((text, i) => `[${word} ${from + i}]\n${text.length > each ? `${text.slice(0, each)} …` : text}`)
    .join("\n\n");
}

// What the model is handed: the text, or the file itself when it has none
function material(
  intro: string,
  pages: string[],
  file: SourceFile | null,
  range?: { from: number; to: number },
  budget = OUTLINE_BUDGET,
  word = "Page",
): ModelMessage {
  if (pages.length > 0)
    return {
      role: "user",
      content: `${intro}\n\n<material>\n${marked(pages, range?.from, range?.to, budget, word)}\n</material>`,
    };
  if (!file) return { role: "user", content: `${intro}\n\n(The file's text isn't available.)` };
  return {
    role: "user",
    content: [
      {
        type: "text",
        text: `${intro}${range ? `\n\nTeach from pages ${range.from}–${range.to} of the attached file.` : ""}`,
      },
      { type: "file", data: file.bytes, mediaType: file.mime, filename: file.name },
    ],
  };
}

function cleanPlan(lessons: z.infer<typeof Planned>[], pageCount: number): PlannedLesson[] {
  return lessons
    .filter((l) => l.title.trim())
    .slice(0, MAX_LESSONS)
    .map((l) => {
      const max = pageCount || 100000;
      const from = Math.min(Math.max(0, Math.round(l.pageFrom)), max);
      const to = Math.min(Math.max(from, Math.round(l.pageTo)), max);
      return {
        kind: l.kind,
        title: l.title.trim().slice(0, 120),
        focus: l.focus.trim().slice(0, 1500),
        pageFrom: from,
        pageTo: from ? to : 0,
      };
    });
}

const planRules = (minutes: number, word: string) => `Rules for the plan:
- One lesson is one day: about ${minutes} minutes, including 5-10 minutes of practice. Size each lesson so it fits; split big topics, join small ones.
- Cover the material in a sensible teaching order, putting first what serves their goal most. Skip covers, contents, prefaces, indexes and answer keys as lessons of their own.
- After every 5-7 lessons add a "review" lesson that revisits and practises the lessons before it (its ${word.toLowerCase()} range may span them, or be 0).
- Give each lesson the ${word.toLowerCase()} range it teaches from, using the [${word} N] markers (or the PDF's page numbers when you were given the file).
- At most ${MAX_LESSONS} lessons. Titles name the actual topic, never "Lesson 3".`;

export async function planCourse(input: {
  course: LearnCourse;
  pages: string[];
  file: SourceFile | null;
  chunked: boolean;
}) {
  const { course, pages, file, chunked } = input;
  const word = chunked ? "Part" : "Page";
  const { output } = await generateText({
    model: answerModel,
    instructions: `${teacher(course)}\n\nYou are planning a day-by-day course from the learner's file.\n\n${planRules(course.minutes_per_day, word)}`,
    messages: [
      material(
        `File: "${course.title}". ${pages.length ? `${pages.length} ${word.toLowerCase()}s.` : ""}\nRead it and plan the course.`,
        pages,
        file,
        undefined,
        OUTLINE_BUDGET,
        word,
      ),
    ],
    output: Output.object({ schema: Outline }),
    temperature: 0.3,
    maxOutputTokens: 16000,
    providerOptions: answerProviderOptions,
    abortSignal: AbortSignal.timeout(240_000),
  });
  return {
    title: output.title.trim().slice(0, 80),
    summary: output.summary.trim().slice(0, 2000),
    lessons: cleanPlan(output.lessons, pages.length),
  };
}

// The rest of the plan, reshaped by what they asked for
export async function adjustPlan(input: {
  course: LearnCourse;
  done: LessonRow[];
  remaining: LessonRow[];
  request: string;
  pages: string[];
  chunked: boolean;
}) {
  const { course, done, remaining, request, pages, chunked } = input;
  const word = chunked ? "Part" : "Page";
  const list = (rows: LessonRow[]) =>
    rows
      .map(
        (l, i) =>
          `${i + 1}. [${l.kind}] ${l.title}${l.page_from ? ` (${word.toLowerCase()}s ${l.page_from}-${l.page_to ?? l.page_from})` : ""}${l.score !== null ? ` · scored ${l.score}%` : ""}\n   ${l.focus}`,
      )
      .join("\n");
  // A short table of contents: the first lines of each page
  const contents = pages
    .map((p, i) => `[${word} ${i + 1}] ${p.slice(0, 120).replace(/\s+/g, " ")}`)
    .join("\n")
    .slice(0, 60_000);
  const { output } = await generateText({
    model: answerModel,
    instructions: `${teacher(course)}\n\nYou are changing the rest of the learner's course plan as they ask. Return the full new list of lessons still to do, in order. Keep what they didn't ask to change. Don't repeat lessons already done unless they ask for revision.\n\n${planRules(course.minutes_per_day, word)}`,
    prompt: `Done so far:\n${list(done) || "(nothing yet)"}\n\nStill to do:\n${list(remaining) || "(nothing)"}\n\n${contents ? `What the file holds, ${word.toLowerCase()} by ${word.toLowerCase()}:\n${contents}\n\n` : ""}What they want changed: ${request}`,
    output: Output.object({
      schema: z.object({
        reply: z.string().describe("One or two sentences telling them what you changed"),
        lessons: z.array(Planned),
      }),
    }),
    temperature: 0.3,
    maxOutputTokens: 14000,
    providerOptions: answerProviderOptions,
    abortSignal: AbortSignal.timeout(180_000),
  });
  return { reply: output.reply.trim(), lessons: cleanPlan(output.lessons, pages.length) };
}

const practiceCount = (minutes: number) => Math.min(10, Math.max(4, Math.round(minutes / 3)));

const lessonRules = (minutes: number) => `How to write the lesson:
- Teach it, don't summarise it: explain simply, show worked examples, and point out common mistakes. Use the material's own examples and wording where it helps, and add your own.
- It must fit about ${minutes} minutes in total with the practice.
- Write ${practiceCount(minutes)} practice questions that check exactly what this lesson taught, from easy to harder. Mix kinds: some "choice", some "short", and at least one "write" task where they produce their own sentence(s) or working. For a language, "write" tasks are speaking and writing practice: ask them to say or write something real about their own life.
- For "choice", the answer must be copied exactly from one of the options.
- Markdown in bodies only; keep paragraphs short. Address the learner as "you".`;

export async function writeLesson(input: {
  course: LearnCourse;
  lesson: LessonRow;
  pages: string[];
  file: SourceFile | null;
  chunked: boolean;
  before: { title: string; score: number | null }[];
  weakPoints: string[];
}) {
  const { course, lesson, pages, file, chunked, before, weakPoints } = input;
  const word = chunked ? "Part" : "Page";
  const range =
    lesson.page_from && (pages.length === 0 || lesson.page_from <= pages.length)
      ? { from: lesson.page_from, to: Math.min(lesson.page_to ?? lesson.page_from, pages.length || 100000) }
      : undefined;
  const isReview = lesson.kind === "review";
  const intro = [
    `Course: "${course.title}"`,
    `Today's ${isReview ? "review" : "lesson"}: ${lesson.title}`,
    `What it covers: ${lesson.focus}`,
    before.length > 0 &&
      `Lessons so far: ${before
        .slice(-12)
        .map((b) => `${b.title}${b.score !== null ? ` (${b.score}%)` : ""}`)
        .join("; ")}`,
    weakPoints.length > 0 && `They found these hard recently, so weave them in: ${weakPoints.slice(0, 8).join("; ")}`,
    isReview && "This is a review day: recap the earlier lessons briefly and give more practice than usual.",
  ]
    .filter(Boolean)
    .join("\n");

  // Without a page range there's nothing particular to read: a review leans on
  // the earlier lessons instead
  const message =
    range || (pages.length === 0 && file)
      ? material(intro, pages, file, range, LESSON_BUDGET, word)
      : ({ role: "user", content: intro } satisfies ModelMessage);

  const { output } = await generateText({
    model: answerModel,
    instructions: `${teacher(course)}\n\nWrite today's lesson.\n\n${lessonRules(course.minutes_per_day)}`,
    messages: [message],
    output: Output.object({ schema: LessonContent }),
    temperature: 0.5,
    maxOutputTokens: 8000,
    providerOptions: answerProviderOptions,
    abortSignal: AbortSignal.timeout(150_000),
  });
  return tidy(output);
}

// An extra practice session from what they've learned, aimed at weak spots
export async function writePractice(input: {
  course: LearnCourse;
  learned: { title: string; focus: string; score: number | null }[];
  weakPoints: string[];
}) {
  const { course, learned, weakPoints } = input;
  const { output } = await generateText({
    model: answerModel,
    instructions: `${teacher(course)}\n\nWrite a practice session: one short recap section of the ideas they keep getting wrong, then the questions. Give ${Math.min(12, practiceCount(course.minutes_per_day) + 3)} questions across the lessons below, weighted towards the weak spots and lower scores.\n\n${lessonRules(course.minutes_per_day)}`,
    prompt: `Course: "${course.title}"\n\nLessons done:\n${learned
      .slice(-25)
      .map((l) => `- ${l.title}${l.score !== null ? ` (scored ${l.score}%)` : ""}: ${l.focus}`)
      .join("\n")}\n\nWeak spots: ${weakPoints.length ? weakPoints.slice(0, 12).join("; ") : "none noted yet"}`,
    output: Output.object({ schema: LessonContent }),
    temperature: 0.6,
    maxOutputTokens: 7000,
    providerOptions: answerProviderOptions,
    abortSignal: AbortSignal.timeout(120_000),
  });
  return tidy(output);
}

// Choice questions whose answer isn't one of the options can't be marked
function tidy(content: LessonContent): LessonContent {
  return {
    ...content,
    practice: content.practice
      .map((q) => {
        if (q.kind !== "choice") return { ...q, options: [] };
        const match = q.options.find((o) => same(o, q.answer));
        return match ? { ...q, answer: match } : { ...q, kind: "short" as const, options: [] };
      })
      .slice(0, 14),
  };
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[.,!?;:'"`’‘“”()]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const same = (a: string, b: string) => norm(a) === norm(b);

// Choices are marked here; written answers by the tutor, in one call
export async function markAnswers(input: {
  course: LearnCourse;
  title: string;
  questions: Question[];
  answers: string[];
}): Promise<{ results: LessonResults; score: number }> {
  const { course, title, questions, answers } = input;
  const items: (QuestionResult | null)[] = questions.map((q, i) => {
    const given = (answers[i] ?? "").trim();
    if (!given) return { correct: false, feedback: "Not answered.", better: q.answer };
    if (q.kind === "choice")
      return same(given, q.answer)
        ? { correct: true, feedback: q.explanation }
        : { correct: false, feedback: q.explanation, better: q.answer };
    if (q.kind === "short" && same(given, q.answer)) return { correct: true, feedback: q.explanation };
    return null;
  });

  const toMark = questions.map((q, i) => ({ q, i })).filter(({ i }) => items[i] === null);
  let summary = "";
  let weakPoints: string[] = [];
  if (toMark.length > 0 || items.some((r) => r && !r.correct)) {
    const { output } = await generateText({
      model: answerModel,
      instructions: `${teacher(course)}\n\nMark the learner's practice for "${title}". Be warm but honest. For each question listed under "Mark these": decide if it is correct (meaning and form both right), partly right, or wrong; give one or two sentences of feedback that explain the mistake; and for anything not fully right give a corrected or better version. Accept any answer that is genuinely right even if it differs from the model answer. Then write a one-sentence summary of how they did and list the specific weak spots (concepts, not question numbers).`,
      prompt: [
        "Mark these:",
        ...toMark.map(
          ({ q, i }) =>
            `#${i} (${q.kind}) ${q.prompt}\nModel answer: ${q.answer}\nTheir answer: ${(answers[i] ?? "").trim()}`,
        ),
        "",
        "Already marked (for the summary):",
        ...items
          .map((r, i) => (r ? `#${i} ${questions[i].prompt} → ${r.correct ? "right" : `wrong (they said "${answers[i] ?? ""}")`}` : ""))
          .filter(Boolean),
      ].join("\n"),
      output: Output.object({
        schema: z.object({
          marks: z.array(
            z.object({
              index: z.number().int(),
              verdict: z.enum(["correct", "partly", "wrong"]),
              feedback: z.string(),
              better: z.string().describe("A corrected or better answer; empty if it was fully right"),
            }),
          ),
          summary: z.string(),
          weakPoints: z.array(z.string()),
        }),
      }),
      temperature: 0.2,
      maxOutputTokens: 4000,
      providerOptions: answerProviderOptions,
      abortSignal: AbortSignal.timeout(90_000),
    });
    for (const mark of output.marks) {
      if (items[mark.index] !== null || !toMark.some((m) => m.i === mark.index)) continue;
      items[mark.index] = {
        correct: mark.verdict === "correct",
        partial: mark.verdict === "partly",
        feedback: mark.feedback,
        better: mark.better || undefined,
      };
    }
    summary = output.summary;
    weakPoints = output.weakPoints.slice(0, 8);
  }

  const final = items.map(
    (r, i) => r ?? { correct: false, feedback: "Couldn't mark this one.", better: questions[i].answer },
  );
  const points = final.reduce((sum, r) => sum + (r.correct ? 1 : r.partial ? 0.5 : 0), 0);
  const score = questions.length ? Math.round((points / questions.length) * 100) : 100;
  if (!summary)
    summary = score === 100 ? "All right. Well done." : `${Math.round(points)} of ${questions.length} right.`;
  return { results: { items: final, summary, weakPoints }, score };
}

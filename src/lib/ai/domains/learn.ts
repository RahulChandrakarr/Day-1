import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { updateCourse } from "@/app/(dashboard)/learn/actions";
import {
  catchUp,
  getCourseSource,
  getCourses,
  getLessons,
  getSubjects,
  recentWeakPoints,
  replaceRemaining,
} from "@/lib/learn/store";
import { adjustPlan } from "@/lib/learn/tutor";
import { courseHref, courseProgress, lessonHref, nextLesson, type LessonRow } from "@/lib/learn/types";
import type { Supabase } from "../types";
import { changed, failed, pick, type Domain } from "./common";

export const learn: Domain = {
  labels: {
    learning_overview: "Checking your lessons…",
    change_learning_plan: "Rewriting the lesson plan…",
    set_learning_schedule: "Changing the study schedule…",
    move_missed_lessons: "Moving missed lessons forward…",
  },
  prompt: `LEARN (Learn section: subjects like English or Maths; each uploaded book or file is a course the tutor split into daily lessons with practice. Each scheduled lesson is also a Plan task for its day.)
- learning_overview: what they're learning, today's lessons, progress, scores and weak spots. Use it for "what do I study today", "how is my English going".
- To change the rest of a course in their words ("slower on tenses", "skip chapter 2", "more speaking"), call change_learning_plan with their request.
- To change minutes a day, study days or start date, call set_learning_schedule.
- Missed lessons can be moved forward with move_missed_lessons.
- Link lessons as [title](/learn/lesson/<id>) and courses as [title](/learn/<id>) so they can open them. New books are uploaded in Learn (link [Learn](/learn)); you can't upload files.`,
  tools: (ctx) => ({
    learning_overview: tool({
      description: "Subjects, courses, today's lessons, progress, scores and weak spots in Learn.",
      inputSchema: z.object({ course: z.string().max(80).optional().describe("Limit to one course by name") }),
      execute: async ({ course }) => {
        const [subjects, courses, lessons] = await Promise.all([
          getSubjects(ctx.supabase),
          getCourses(ctx.supabase),
          getLessons(ctx.supabase),
        ]);
        let list = courses;
        if (course) {
          const found = pick(courses, course, (c) => c.title);
          if ("error" in found) return failed(found.error);
          list = [found.item];
        }
        const courseInfo = await Promise.all(
          list.map(async (c) => {
            const own = lessons.filter((l) => l.course_id === c.id);
            const progress = courseProgress(own);
            const next = nextLesson(own);
            const missed = own.filter(
              (l) => !l.done && l.kind !== "practice" && l.scheduled_on && l.scheduled_on < ctx.today,
            ).length;
            return {
              id: c.id,
              link: courseHref(c.id),
              title: c.title,
              subject: subjects.find((s) => s.id === c.subject_id)?.name ?? null,
              status: c.status,
              goal: c.goal || null,
              minutesPerDay: c.minutes_per_day,
              studyDays: c.weekdays,
              lessonsDone: progress.done,
              lessonsTotal: progress.total,
              averageScore: progress.average,
              missedLessons: missed,
              next: next ? brief(next) : null,
              finishesOn: own.filter((l) => l.kind !== "practice" && l.scheduled_on).at(-1)?.scheduled_on ?? null,
              recentScores: own
                .filter((l) => l.score !== null)
                .sort((a, b) => ((a.completed_at ?? "") < (b.completed_at ?? "") ? 1 : -1))
                .slice(0, 5)
                .map((l) => ({ title: l.title, score: l.score })),
              weakSpots: await recentWeakPoints(ctx.supabase, c.id, 6),
            };
          }),
        );
        return {
          subjects: subjects.map((s) => s.name),
          today: lessons
            .filter((l) => l.scheduled_on === ctx.today && l.kind !== "practice")
            .map((l) => ({ ...brief(l), course: courses.find((c) => c.id === l.course_id)?.title })),
          courses: courseInfo,
        };
      },
    }),

    change_learning_plan: tool({
      description:
        "Rewrite the lessons still to do in a course, following the user's request. Finished lessons stay. Takes up to a minute.",
      inputSchema: z.object({
        course: z.string().min(1).describe("Course name or id"),
        request: z.string().min(3).max(1000).describe("What to change, in the user's words"),
      }),
      execute: async ({ course, request }) => {
        const found = pick(await getCourses(ctx.supabase), course, (c) => c.title);
        if ("error" in found) return failed(found.error);
        const c = found.item;
        if (c.status !== "ready") return failed("That course isn't planned yet.");
        const [lessons, { pages, chunked }] = await Promise.all([
          getLessons(ctx.supabase, { courseId: c.id }),
          getCourseSource(ctx.supabase, c),
        ]);
        const planned = lessons.filter((l) => l.kind !== "practice");
        const result = await adjustPlan({
          course: c,
          done: planned.filter((l) => l.done),
          remaining: planned.filter((l) => !l.done),
          request,
          pages,
          chunked,
        });
        if (!result.lessons.length) return failed("The tutor couldn't make a plan from that request.");
        await replaceRemaining(ctx.supabase, c, result.lessons, ctx.today);
        return changed(ctx, result.reply, { lessonsToGo: result.lessons.length, link: courseHref(c.id) });
      },
    }),

    set_learning_schedule: tool({
      description: "Change a course's minutes a day, study weekdays or start date. Lessons still to do move to fit.",
      inputSchema: z.object({
        course: z.string().min(1),
        minutesPerDay: z.number().int().min(5).max(120).optional(),
        weekdays: z
          .array(z.number().int().min(0).max(6))
          .min(1)
          .optional()
          .describe("Days to study, 0 = Sunday … 6 = Saturday"),
        startOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
      execute: async ({ course, minutesPerDay, weekdays, startOn }) => {
        const found = pick(await getCourses(ctx.supabase), course, (c) => c.title);
        if ("error" in found) return failed(found.error);
        const c = found.item;
        const result = await updateCourse(c.id, {
          title: c.title,
          goal: c.goal,
          instructions: c.instructions,
          minutes: minutesPerDay ?? c.minutes_per_day,
          weekdays: weekdays ?? c.weekdays,
          startOn: startOn ?? c.start_on,
        });
        if (!result.ok) return failed(result.error);
        return changed(ctx, `Updated the schedule for "${c.title}".`);
      },
    }),

    move_missed_lessons: tool({
      description: "Move lessons missed on earlier days to the next study days.",
      inputSchema: z.object({}),
      execute: async () => {
        const moved = await catchUp(ctx.supabase, ctx.today);
        return moved ? changed(ctx, `Moved ${moved} missed lesson${moved === 1 ? "" : "s"} forward.`) : { done: true, summary: "Nothing was missed." };
      },
    }),
  }),
};

const brief = (l: LessonRow) => ({
  id: l.id,
  link: lessonHref(l.id),
  title: `${l.kind === "review" ? "Review: " : ""}${l.title}`,
  date: l.scheduled_on,
  done: l.done,
  score: l.score,
});

// For the morning check-in: today's lessons and how learning is going
export async function learnBriefingContext(supabase: Supabase, today: string) {
  await catchUp(supabase, today).catch(() => 0);
  const [courses, lessons] = await Promise.all([getCourses(supabase), getLessons(supabase)]);
  if (courses.length === 0) return null;
  const scored = lessons
    .filter((l) => l.score !== null && l.completed_at)
    .sort((a, b) => (a.completed_at! < b.completed_at! ? 1 : -1));
  return {
    todaysLessons: lessons
      .filter((l) => l.scheduled_on === today && l.kind !== "practice")
      .map((l) => ({
        title: l.title,
        course: courses.find((c) => c.id === l.course_id)?.title,
        minutes: courses.find((c) => c.id === l.course_id)?.minutes_per_day,
        done: l.done,
      })),
    lastScores: scored.slice(0, 3).map((l) => ({ title: l.title, score: l.score })),
    courses: courses.map((c) => {
      const p = courseProgress(lessons.filter((l) => l.course_id === c.id));
      return { title: c.title, done: p.done, total: p.total };
    }),
  };
}

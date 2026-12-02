import "server-only";
import { addDays } from "@/lib/finance";
import type { Supabase } from "@/lib/ai/types";
import type { PlannedLesson, SourceFile } from "./tutor";
import {
  lessonHref,
  type LearnCourse,
  type LearnSubject,
  type LessonContent,
  type LessonKind,
  type LessonResults,
  type LessonRow,
} from "./types";

// Reading and writing Learn, with whichever Supabase client the caller has
// (a page, an action, an API route or the assistant). Row-level security
// keeps every query to the signed-in user's own rows.

const COURSE_COLUMNS =
  "id, subject_id, document_id, title, goal, instructions, minutes_per_day, weekdays, start_on, status, error, summary, created_at";
const LESSON_COLUMNS =
  "id, course_id, kind, position, title, focus, page_from, page_to, scheduled_on, plan_item_id, score, completed_at, intro:content->>intro, plan_item:plan_items(done)";

type LessonSelect = Omit<LessonRow, "done" | "prepared"> & {
  intro: string | null;
  plan_item: { done: boolean } | { done: boolean }[] | null;
};

const toLesson = ({ intro, plan_item, ...row }: LessonSelect): LessonRow => {
  const item = Array.isArray(plan_item) ? plan_item[0] : plan_item;
  return { ...row, prepared: intro !== null, done: row.completed_at !== null || Boolean(item?.done) };
};

export async function getSubjects(supabase: Supabase): Promise<LearnSubject[]> {
  const { data, error } = await supabase
    .from("learn_subjects")
    .select("id, name, emoji, position")
    .order("position")
    .order("created_at");
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getCourses(supabase: Supabase): Promise<LearnCourse[]> {
  const { data, error } = await supabase
    .from("learn_courses")
    .select(COURSE_COLUMNS)
    .order("created_at")
    .returns<LearnCourse[]>();
  if (error) throw new Error(error.message);
  return data ?? [];
}

export async function getCourse(supabase: Supabase, id: string): Promise<LearnCourse | null> {
  const { data, error } = await supabase
    .from("learn_courses")
    .select(COURSE_COLUMNS)
    .eq("id", id)
    .maybeSingle<LearnCourse>();
  if (error) throw new Error(error.message);
  return data;
}

export async function getLessons(
  supabase: Supabase,
  filter: { courseId?: string; on?: string } = {},
): Promise<LessonRow[]> {
  let query = supabase.from("learn_lessons").select(LESSON_COLUMNS);
  if (filter.courseId) query = query.eq("course_id", filter.courseId);
  if (filter.on) query = query.eq("scheduled_on", filter.on);
  const { data, error } = await query.order("position").returns<LessonSelect[]>();
  if (error) throw new Error(error.message);
  return (data ?? []).map(toLesson);
}

export type FullLesson = LessonRow & {
  content: LessonContent | null;
  answers: string[] | null;
  results: LessonResults | null;
};

export async function getLesson(supabase: Supabase, id: string): Promise<FullLesson | null> {
  const { data, error } = await supabase
    .from("learn_lessons")
    .select(`${LESSON_COLUMNS}, content, answers, results`)
    .eq("id", id)
    .maybeSingle<LessonSelect & Pick<FullLesson, "content" | "answers" | "results">>();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const { content, answers, results, ...rest } = data;
  return { ...toLesson(rest), content, answers, results };
}

// The file a course was built from: its text by page, and the file itself
// for files that have no text (photos, scans)
export async function getCourseSource(supabase: Supabase, course: LearnCourse) {
  const [{ data }, doc] = await Promise.all([
    supabase.from("learn_courses").select("source").eq("id", course.id).single<{ source: string[] }>(),
    course.document_id
      ? supabase
          .from("documents")
          .select("name, path, mime")
          .eq("id", course.document_id)
          .maybeSingle<{ name: string; path: string; mime: string }>()
          .then((r) => r.data)
      : null,
  ]);
  const pages = Array.isArray(data?.source) ? data.source : [];
  return {
    pages,
    // Word, Excel and text files are cut into parts rather than real pages
    chunked: doc ? doc.mime !== "application/pdf" : true,
    doc,
  };
}

export async function downloadFile(
  supabase: Supabase,
  doc: { name: string; path: string; mime: string },
): Promise<SourceFile | null> {
  const { data, error } = await supabase.storage.from("documents").download(doc.path);
  if (error || !data) return null;
  return { bytes: new Uint8Array(await data.arrayBuffer()), mime: doc.mime || data.type, name: doc.name };
}

// What they found hard lately, from their marked lessons
export async function recentWeakPoints(supabase: Supabase, courseId: string, limit = 10) {
  const { data } = await supabase
    .from("learn_lessons")
    .select("weak:results->weakPoints")
    .eq("course_id", courseId)
    .not("results", "is", null)
    .order("completed_at", { ascending: false })
    .limit(6)
    .returns<{ weak: string[] | null }[]>();
  return [...new Set((data ?? []).flatMap((r) => (Array.isArray(r.weak) ? r.weak : [])))].slice(0, limit);
}

// ---------------------------------------------------------------------------
// Lessons in, and the schedule
// ---------------------------------------------------------------------------

// Replaces the lessons still to do with a new list (keeping finished ones),
// then lays the course out on the calendar again.
export async function replaceRemaining(
  supabase: Supabase,
  course: LearnCourse,
  planned: PlannedLesson[],
  today: string,
) {
  const lessons = await getLessons(supabase, { courseId: course.id });
  const kept = lessons.filter((l) => l.done || l.kind === "practice");
  const dropped = lessons.filter((l) => !l.done && l.kind !== "practice");
  const start = kept.reduce((max, l) => Math.max(max, l.position + 1), 0);

  if (dropped.length) {
    const items = dropped.map((l) => l.plan_item_id).filter((id): id is string => Boolean(id));
    const { error } = await supabase.from("learn_lessons").delete().in("id", dropped.map((l) => l.id));
    if (error) throw new Error(error.message);
    if (items.length) await supabase.from("plan_items").delete().in("id", items);
  }
  if (planned.length) {
    const { error } = await supabase.from("learn_lessons").insert(
      planned.map((p, i) => ({
        course_id: course.id,
        kind: p.kind,
        position: start + i,
        title: p.title,
        focus: p.focus,
        page_from: p.pageFrom || null,
        page_to: p.pageFrom ? p.pageTo || p.pageFrom : null,
      })),
    );
    if (error) throw new Error(error.message);
  }
  await reschedule(supabase, course, today);
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

// The next `count` study days from `from`, skipping days already taken
export function studyDays(from: string, weekdays: number[], count: number, taken: Set<string>) {
  const days = weekdays.length ? weekdays : [0, 1, 2, 3, 4, 5, 6];
  const out: string[] = [];
  for (let date = from; out.length < count; date = addDays(date, 1)) {
    if (days.includes(weekday(date)) && !taken.has(date)) out.push(date);
  }
  return out;
}

const taskTitle = (lesson: Pick<LessonRow, "kind" | "title">, minutes: number) =>
  `${lesson.kind === "review" ? "Review: " : ""}${lesson.title} · ${minutes} min`.slice(0, 200);

// Puts every lesson still to do on a study day, one a day, from today (or
// the start date) on. Missed lessons move forward. Each scheduled lesson
// gets a Plan task for its day, so it shows in that day's to-dos.
export async function reschedule(supabase: Supabase, course: LearnCourse, today: string) {
  const lessons = (await getLessons(supabase, { courseId: course.id })).filter((l) => l.kind !== "practice");
  const open = lessons.filter((l) => !l.done);
  const from = course.start_on > today ? course.start_on : today;
  // Days that already had their lesson finished don't get another one
  const taken = new Set(
    lessons.filter((l) => l.done && l.scheduled_on && l.scheduled_on >= from).map((l) => l.scheduled_on as string),
  );
  const dates = studyDays(from, course.weekdays, open.length, taken);
  const placed = open.map((l, i) => ({ ...l, scheduled_on: dates[i] }));

  // One goal per year the course runs in holds its tasks
  const months = new Map<number, Set<number>>();
  for (const l of [...lessons.filter((l) => l.done && l.plan_item_id && l.scheduled_on), ...placed]) {
    const year = Number(l.scheduled_on!.slice(0, 4));
    const set = months.get(year) ?? new Set<number>();
    set.add(Number(l.scheduled_on!.slice(5, 7)));
    months.set(year, set);
  }
  const goals = await syncGoals(supabase, course, months);

  const items = placed.map((l) => ({
    id: l.plan_item_id ?? crypto.randomUUID(),
    goal_id: goals.get(Number(l.scheduled_on.slice(0, 4)))!,
    level: "day",
    period: l.scheduled_on,
    title: taskTitle(l, course.minutes_per_day),
    link: lessonHref(l.id),
    position: 100 + (l.position % 1000),
  }));
  if (items.length) {
    const { error } = await supabase.from("plan_items").upsert(items, { onConflict: "id" });
    if (error) throw new Error(error.message);
    const { error: lessonError } = await supabase.from("learn_lessons").upsert(
      placed.map((l, i) => ({
        id: l.id,
        course_id: course.id,
        kind: l.kind,
        title: l.title,
        position: l.position,
        scheduled_on: l.scheduled_on,
        plan_item_id: items[i].id,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: "id" },
    );
    if (lessonError) throw new Error(lessonError.message);
  }
  return { scheduled: placed.length, until: dates.at(-1) ?? null };
}

async function syncGoals(supabase: Supabase, course: LearnCourse, months: Map<number, Set<number>>) {
  const [{ data: subject }, { data: existing, error }] = await Promise.all([
    supabase.from("learn_subjects").select("emoji").eq("id", course.subject_id).maybeSingle<{ emoji: string }>(),
    supabase.from("plan_goals").select("id, year").eq("learn_course_id", course.id),
  ]);
  if (error) throw new Error(error.message);
  const byYear = new Map((existing ?? []).map((g) => [g.year as number, g.id as string]));
  const rows = [...months].map(([year, set]) => ({
    id: byYear.get(year) ?? crypto.randomUUID(),
    year,
    learn_course_id: course.id,
    title: course.title.slice(0, 80),
    emoji: subject?.emoji ?? "📘",
    notes: "Lessons from Learn. Open a task to start that day's lesson.",
    start_month: Math.min(...set),
    end_month: Math.max(...set),
    updated_at: new Date().toISOString(),
  }));
  if (rows.length) {
    const { error: upsertError } = await supabase.from("plan_goals").upsert(rows, { onConflict: "id" });
    if (upsertError) throw new Error(upsertError.message);
  }
  // Years with no lessons left lose their goal
  const unused = [...byYear].filter(([year]) => !months.has(year)).map(([, id]) => id);
  if (unused.length) await supabase.from("plan_goals").delete().in("id", unused);
  return new Map(rows.map((r) => [r.year, r.id]));
}

// Lessons missed on earlier days move forward to the next study days
export async function catchUp(supabase: Supabase, today: string) {
  const { data } = await supabase
    .from("learn_lessons")
    .select("course_id, plan_item:plan_items(done)")
    .neq("kind", "practice")
    .is("completed_at", null)
    .lt("scheduled_on", today)
    .returns<{ course_id: string; plan_item: { done: boolean } | null }[]>();
  const missed = (data ?? []).filter((r) => !r.plan_item?.done);
  const ids = [...new Set(missed.map((r) => r.course_id))];
  for (const id of ids) {
    const course = await getCourse(supabase, id);
    if (course?.status === "ready") await reschedule(supabase, course, today);
  }
  return missed.length;
}

// A lesson finished: it counts for today, its Plan task is ticked, and the
// rest of the course closes up behind it
export async function finishLesson(
  supabase: Supabase,
  lesson: LessonRow,
  course: LearnCourse,
  today: string,
  marked: { answers: string[]; results: LessonResults; score: number },
) {
  const { error } = await supabase
    .from("learn_lessons")
    .update({
      answers: marked.answers,
      results: marked.results,
      score: marked.score,
      completed_at: lesson.completed_at ?? new Date().toISOString(),
      // Done ahead of time: it moves to today, and the plan pulls forward
      scheduled_on:
        lesson.kind === "practice" || !lesson.scheduled_on || lesson.scheduled_on > today
          ? lesson.kind === "practice"
            ? null
            : today
          : lesson.scheduled_on,
      updated_at: new Date().toISOString(),
    })
    .eq("id", lesson.id);
  if (error) throw new Error(error.message);
  if (lesson.plan_item_id)
    await supabase
      .from("plan_items")
      .update({
        done: true,
        done_at: new Date().toISOString(),
        ...(lesson.scheduled_on && lesson.scheduled_on > today ? { period: today } : {}),
      })
      .eq("id", lesson.plan_item_id);
  if (lesson.kind !== "practice" && lesson.scheduled_on !== today) await reschedule(supabase, course, today);
}

export async function addPracticeLesson(
  supabase: Supabase,
  course: LearnCourse,
  content: LessonContent,
  kind: LessonKind = "practice",
) {
  const { data: last } = await supabase
    .from("learn_lessons")
    .select("position")
    .eq("course_id", course.id)
    .order("position", { ascending: false })
    .limit(1)
    .maybeSingle<{ position: number }>();
  const { data, error } = await supabase
    .from("learn_lessons")
    .insert({
      course_id: course.id,
      kind,
      position: (last?.position ?? 0) + 1,
      title: `Practice: ${course.title}`.slice(0, 120),
      focus: "Mixed practice from the lessons so far, aimed at what you found hard.",
      content,
    })
    .select("id")
    .single<{ id: string }>();
  if (error) throw new Error(error.message);
  return data.id;
}

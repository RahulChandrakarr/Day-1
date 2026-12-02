"use server";

import { revalidatePath } from "next/cache";
import { todayISO } from "@/lib/finance";
import { catchUp, getCourse, reschedule } from "@/lib/learn/store";
import { createClient } from "@/lib/supabase/server";

type Result = { ok: true } | { ok: false; error: string };

const uuid = /^[0-9a-f-]{36}$/i;
const clean = (value: unknown, max: number) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
const cleanBlock = (value: unknown, max: number) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

function cleanWeekdays(value: unknown) {
  const days = Array.isArray(value)
    ? [...new Set(value.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : [];
  return days.length ? days : null;
}

const validDate = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

// Learn changes show in Plan, Overview and Documents too
function touch() {
  revalidatePath("/", "layout");
}

// Called by the page after an API route changed things, so pages kept in
// the browser's memory are fetched fresh next time
export async function refreshLearn() {
  touch();
}

// ---------------------------------------------------------------------------
// Subjects
// ---------------------------------------------------------------------------
export async function saveSubject(input: {
  id?: string | null;
  name: string;
  emoji: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const name = clean(input.name, 40);
  if (!name) return { ok: false, error: "Give the subject a name." };
  const emoji = clean(input.emoji, 8) || "📘";
  const supabase = await createClient();
  if (input.id) {
    if (!uuid.test(input.id)) return { ok: false, error: "Subject not found." };
    const { error } = await supabase.from("learn_subjects").update({ name, emoji }).eq("id", input.id);
    if (error) return { ok: false, error: duplicate(error.message) };
    touch();
    return { ok: true, id: input.id };
  }
  const { count } = await supabase.from("learn_subjects").select("id", { count: "exact", head: true });
  const { data, error } = await supabase
    .from("learn_subjects")
    .insert({ name, emoji, position: count ?? 0 })
    .select("id")
    .single<{ id: string }>();
  if (error) return { ok: false, error: duplicate(error.message) };
  touch();
  return { ok: true, id: data.id };
}

const duplicate = (message: string) =>
  message.includes("learn_subjects_user_name") ? "You already have a subject with that name." : message;

export async function deleteSubject(id: string): Promise<Result> {
  if (!uuid.test(id)) return { ok: false, error: "Subject not found." };
  const supabase = await createClient();
  // Courses, lessons and their Plan tasks go with it; the files stay in Documents
  const { error } = await supabase.from("learn_subjects").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  touch();
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------
type CourseSettings = {
  title: string;
  goal: string;
  instructions: string;
  minutes: number;
  weekdays: number[];
  startOn: string;
};

function cleanSettings(input: CourseSettings) {
  const title = clean(input.title, 80);
  if (!title) return { error: "Give it a name." } as const;
  const minutes = Math.round(Number(input.minutes));
  if (!Number.isFinite(minutes) || minutes < 5 || minutes > 120)
    return { error: "Pick between 5 and 120 minutes a day." } as const;
  const weekdays = cleanWeekdays(input.weekdays);
  if (!weekdays) return { error: "Pick at least one day of the week." } as const;
  if (!validDate(input.startOn)) return { error: "Pick a start date." } as const;
  return {
    row: {
      title,
      goal: cleanBlock(input.goal, 500),
      instructions: cleanBlock(input.instructions, 1000),
      minutes_per_day: minutes,
      weekdays,
      start_on: input.startOn,
    },
  } as const;
}

// The file is already in storage (uploaded from the browser): it's filed in
// Documents under the subject's name, and becomes a course
export async function createCourse(
  input: CourseSettings & {
    subjectId: string;
    file: { path: string; name: string; mime: string; size: number };
  },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  if (!uid) return { ok: false, error: "Not signed in." };
  if (!uuid.test(input.subjectId)) return { ok: false, error: "Pick a subject." };
  const settings = cleanSettings(input);
  if ("error" in settings) return { ok: false, error: settings.error ?? "Check the details." };
  const file = input.file;
  if (typeof file?.path !== "string" || !file.path.startsWith(`${uid}/`))
    return { ok: false, error: "Invalid file." };

  const { data: subject } = await supabase
    .from("learn_subjects")
    .select("name")
    .eq("id", input.subjectId)
    .maybeSingle<{ name: string }>();
  if (!subject) return { ok: false, error: "Pick a subject." };

  const { data: doc, error: docError } = await supabase
    .from("documents")
    .insert({
      name: clean(file.name, 120) || settings.row.title,
      folder: subject.name,
      path: file.path,
      mime: clean(file.mime, 100),
      size: Math.max(0, Math.round(Number(file.size) || 0)),
    })
    .select("id")
    .single<{ id: string }>();
  if (docError) {
    await supabase.storage.from("documents").remove([file.path]);
    return { ok: false, error: docError.message };
  }

  const { data, error } = await supabase
    .from("learn_courses")
    .insert({ ...settings.row, subject_id: input.subjectId, document_id: doc.id })
    .select("id")
    .single<{ id: string }>();
  if (error) return { ok: false, error: error.message };
  touch();
  return { ok: true, id: data.id };
}

export async function updateCourse(id: string, input: CourseSettings): Promise<Result> {
  if (!uuid.test(id)) return { ok: false, error: "Course not found." };
  const settings = cleanSettings(input);
  if ("error" in settings) return { ok: false, error: settings.error ?? "Check the details." };
  const supabase = await createClient();
  const before = await getCourse(supabase, id);
  if (!before) return { ok: false, error: "Course not found." };

  const { error } = await supabase
    .from("learn_courses")
    .update({ ...settings.row, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) return { ok: false, error: error.message };

  // Lessons not opened yet are written again with the new length and style
  const row = settings.row;
  if (
    row.minutes_per_day !== before.minutes_per_day ||
    row.instructions !== before.instructions ||
    row.goal !== before.goal
  )
    await supabase
      .from("learn_lessons")
      .update({ content: null })
      .eq("course_id", id)
      .neq("kind", "practice")
      .is("completed_at", null)
      .is("answers", null);

  const course = await getCourse(supabase, id);
  if (course?.status === "ready") {
    try {
      await reschedule(supabase, course, todayISO());
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Couldn't move the lessons." };
    }
  }
  touch();
  return { ok: true };
}

export async function deleteCourse(id: string, removeFile: boolean): Promise<Result> {
  if (!uuid.test(id)) return { ok: false, error: "Course not found." };
  const supabase = await createClient();
  const course = await getCourse(supabase, id);
  if (!course) return { ok: false, error: "Course not found." };
  // Its lessons and their Plan tasks go with it
  const { error } = await supabase.from("learn_courses").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  if (removeFile && course.document_id) {
    const { data: doc } = await supabase
      .from("documents")
      .select("path")
      .eq("id", course.document_id)
      .maybeSingle<{ path: string }>();
    if (doc) {
      await supabase.storage.from("documents").remove([doc.path]);
      await supabase.from("documents").delete().eq("id", course.document_id);
    }
  }
  touch();
  return { ok: true };
}

// Missed lessons move to the next study days
export async function catchUpLessons(): Promise<{ ok: true; moved: number } | { ok: false; error: string }> {
  try {
    const moved = await catchUp(await createClient(), todayISO());
    touch();
    return { ok: true, moved };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't move the lessons." };
  }
}

export async function deleteLesson(id: string): Promise<Result> {
  if (!uuid.test(id)) return { ok: false, error: "Lesson not found." };
  const supabase = await createClient();
  const { data } = await supabase
    .from("learn_lessons")
    .select("course_id, plan_item_id")
    .eq("id", id)
    .maybeSingle<{ course_id: string; plan_item_id: string | null }>();
  if (!data) return { ok: false, error: "Lesson not found." };
  const { error } = await supabase.from("learn_lessons").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  if (data.plan_item_id) await supabase.from("plan_items").delete().eq("id", data.plan_item_id);
  const course = await getCourse(supabase, data.course_id);
  if (course?.status === "ready") await reschedule(supabase, course, todayISO());
  touch();
  return { ok: true };
}

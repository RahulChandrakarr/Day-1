import { notFound } from "next/navigation";
import LessonView from "@/components/learn/lesson-view";
import { todayISO } from "@/lib/finance";
import { getCourse, getLesson, getLessons, getSubjects } from "@/lib/learn/store";
import { nextLesson } from "@/lib/learn/types";
import { createClient } from "@/lib/supabase/server";

export default async function LessonPage({ params }: PageProps<"/learn/lesson/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const lesson = await getLesson(supabase, id);
  if (!lesson) notFound();
  const [course, subjects, lessons] = await Promise.all([
    getCourse(supabase, lesson.course_id),
    getSubjects(supabase),
    getLessons(supabase, { courseId: lesson.course_id }),
  ]);
  if (!course) notFound();
  const next = nextLesson(lessons.filter((l) => l.id !== lesson.id));

  return (
    <LessonView
      today={todayISO()}
      lesson={lesson}
      course={course}
      emoji={subjects.find((s) => s.id === course.subject_id)?.emoji ?? "📘"}
      next={next ? { id: next.id, title: next.title, scheduled_on: next.scheduled_on } : null}
    />
  );
}

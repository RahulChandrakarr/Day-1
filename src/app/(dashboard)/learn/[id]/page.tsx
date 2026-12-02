import { notFound } from "next/navigation";
import CourseView from "@/components/learn/course-view";
import { todayISO } from "@/lib/finance";
import { getCourse, getCourses, getLessons, getSubjects } from "@/lib/learn/store";
import { createClient } from "@/lib/supabase/server";

export default async function CoursePage({ params }: PageProps<"/learn/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [course, courses, subjects, lessons] = await Promise.all([
    getCourse(supabase, id),
    getCourses(supabase),
    getSubjects(supabase),
    getLessons(supabase, { courseId: id }),
  ]);
  if (!course) notFound();
  const { data: doc } = course.document_id
    ? await supabase
        .from("documents")
        .select("id, name, mime")
        .eq("id", course.document_id)
        .maybeSingle<{ id: string; name: string; mime: string }>()
    : { data: null };

  return (
    <CourseView
      today={todayISO()}
      course={course}
      courses={courses}
      subjects={subjects}
      lessons={lessons}
      doc={doc}
    />
  );
}

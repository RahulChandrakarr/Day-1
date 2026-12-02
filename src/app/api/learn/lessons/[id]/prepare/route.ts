import { jsonError } from "@/lib/ai/session";
import { downloadFile, getCourseSource, getLessons, recentWeakPoints } from "@/lib/learn/store";
import { lessonRequest } from "@/lib/learn/route";
import { writeLesson } from "@/lib/learn/tutor";

export const maxDuration = 300;

// The tutor writes the lesson the first time it's opened
export async function POST(_req: Request, ctx: RouteContext<"/api/learn/lessons/[id]/prepare">) {
  const r = await lessonRequest((await ctx.params).id);
  if ("error" in r) return r.error;
  const { supabase, lesson, course } = r;
  if (lesson.content) return Response.json({ ok: true });

  try {
    const [{ pages, chunked, doc }, lessons, weakPoints] = await Promise.all([
      getCourseSource(supabase, course),
      getLessons(supabase, { courseId: course.id }),
      recentWeakPoints(supabase, course.id),
    ]);
    const file = pages.length === 0 && doc ? await downloadFile(supabase, doc) : null;
    const content = await writeLesson({
      course,
      lesson,
      pages,
      file,
      chunked,
      before: lessons
        .filter((l) => l.kind !== "practice" && l.position < lesson.position)
        .map((l) => ({ title: l.title, score: l.score })),
      weakPoints,
    });
    const { error } = await supabase
      .from("learn_lessons")
      .update({ content, updated_at: new Date().toISOString() })
      .eq("id", lesson.id)
      .is("content", null);
    if (error) return jsonError(error.message, 500);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("[learn] lesson failed:", error);
    return jsonError("Your tutor couldn't write this lesson just now. Try again.", 500);
  }
}

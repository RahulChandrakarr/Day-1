import { jsonError } from "@/lib/ai/session";
import { addPracticeLesson, getLessons, recentWeakPoints } from "@/lib/learn/store";
import { courseRequest } from "@/lib/learn/route";
import { writePractice } from "@/lib/learn/tutor";

export const maxDuration = 180;

// An extra practice session from the lessons done so far
export async function POST(_req: Request, ctx: RouteContext<"/api/learn/courses/[id]/practice">) {
  const r = await courseRequest((await ctx.params).id);
  if ("error" in r) return r.error;
  const { supabase, course } = r;
  const [lessons, weakPoints] = await Promise.all([
    getLessons(supabase, { courseId: course.id }),
    recentWeakPoints(supabase, course.id, 12),
  ]);
  const learned = lessons.filter((l) => l.kind !== "practice" && l.done);
  // Nothing done yet: practise the first few lessons ahead
  const basis = learned.length ? learned : lessons.filter((l) => l.kind === "lesson").slice(0, 2);
  if (basis.length === 0) return jsonError("There's nothing to practise yet.", 409);
  try {
    const content = await writePractice({ course, learned: basis, weakPoints });
    const id = await addPracticeLesson(supabase, course, content);
    return Response.json({ id });
  } catch (error) {
    console.error("[learn] practice failed:", error);
    return jsonError("The practice couldn't be written just now. Try again.", 500);
  }
}

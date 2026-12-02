import { jsonError } from "@/lib/ai/session";
import { todayISO } from "@/lib/finance";
import { getCourseSource, getLessons, replaceRemaining } from "@/lib/learn/store";
import { courseRequest } from "@/lib/learn/route";
import { adjustPlan } from "@/lib/learn/tutor";

export const maxDuration = 300;

// Reshapes the lessons still to do, as they ask: "slower on tenses", "skip chapter 4"
export async function POST(req: Request, ctx: RouteContext<"/api/learn/courses/[id]/adjust">) {
  const r = await courseRequest((await ctx.params).id);
  if ("error" in r) return r.error;
  const { supabase, course } = r;
  if (course.status !== "ready") return jsonError("The plan isn't ready yet.", 409);
  const body = (await req.json().catch(() => ({}))) as { request?: unknown };
  const request = typeof body.request === "string" ? body.request.trim().slice(0, 1000) : "";
  if (request.length < 3) return jsonError("Say what you'd like changed.", 400);

  try {
    const [lessons, { pages, chunked }] = await Promise.all([
      getLessons(supabase, { courseId: course.id }),
      getCourseSource(supabase, course),
    ]);
    const planned = lessons.filter((l) => l.kind !== "practice");
    const result = await adjustPlan({
      course,
      done: planned.filter((l) => l.done),
      remaining: planned.filter((l) => !l.done),
      request,
      pages,
      chunked,
    });
    if (result.lessons.length === 0) return jsonError("The tutor couldn't make a plan from that. Try saying it another way.", 422);
    await replaceRemaining(supabase, course, result.lessons, todayISO());
    return Response.json({ reply: result.reply, lessons: result.lessons.length });
  } catch (error) {
    console.error("[learn] adjust failed:", error);
    return jsonError("The plan couldn't be changed just now. Try again.", 500);
  }
}

import { jsonError } from "@/lib/ai/session";
import { todayISO } from "@/lib/finance";
import { finishLesson } from "@/lib/learn/store";
import { lessonRequest } from "@/lib/learn/route";
import { markAnswers } from "@/lib/learn/tutor";

export const maxDuration = 120;

// Marks the practice, saves it, and ticks the lesson off
export async function POST(req: Request, ctx: RouteContext<"/api/learn/lessons/[id]/check">) {
  const r = await lessonRequest((await ctx.params).id);
  if ("error" in r) return r.error;
  const { supabase, lesson, course } = r;
  if (!lesson.content) return jsonError("Open the lesson first.", 409);
  const body = (await req.json().catch(() => ({}))) as { answers?: unknown };
  const questions = lesson.content.practice;
  const answers = questions.map((_, i) => {
    const a = Array.isArray(body.answers) ? body.answers[i] : "";
    return typeof a === "string" ? a.slice(0, 2000) : "";
  });
  try {
    const marked = await markAnswers({ course, title: lesson.title, questions, answers });
    await finishLesson(supabase, lesson, course, todayISO(), { answers, ...marked });
    return Response.json({ results: marked.results, score: marked.score });
  } catch (error) {
    console.error("[learn] marking failed:", error);
    return jsonError("Your answers couldn't be marked just now. Try again.", 500);
  }
}

import { after } from "next/server";
import { jsonError } from "@/lib/ai/session";
import { todayISO } from "@/lib/finance";
import { buildCourse } from "@/lib/learn/build";
import { courseRequest } from "@/lib/learn/route";

// Reading a whole book and planning it can take a couple of minutes
export const maxDuration = 300;

// Starts reading the course's file; the page watches the status change
export async function POST(_req: Request, ctx: RouteContext<"/api/learn/courses/[id]/build">) {
  const req = await courseRequest((await ctx.params).id);
  if ("error" in req) return req.error;
  const { supabase, course } = req;
  if (course.status === "building") return Response.json({ ok: true });
  if (course.status === "ready") return jsonError("This course is already planned.", 409);

  const { error } = await supabase
    .from("learn_courses")
    .update({ status: "building", error: "", updated_at: new Date().toISOString() })
    .eq("id", course.id);
  if (error) return jsonError(error.message, 500);
  const today = todayISO();
  after(() => buildCourse(supabase, course.id, today));
  return Response.json({ ok: true });
}

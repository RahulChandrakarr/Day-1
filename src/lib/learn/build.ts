import "server-only";
import type { Supabase } from "@/lib/ai/types";
import { extractPages, modelReadable, UnreadableFile } from "./extract";
import { downloadFile, getCourse, getCourseSource, replaceRemaining } from "./store";
import { planCourse } from "./tutor";

// Reads a course's file and lays out its lessons: status goes building →
// ready (or failed, with a reason the page shows).
export async function buildCourse(supabase: Supabase, courseId: string, today: string) {
  const fail = async (message: string) => {
    await supabase
      .from("learn_courses")
      .update({ status: "failed", error: message.slice(0, 500), updated_at: new Date().toISOString() })
      .eq("id", courseId);
  };

  try {
    const course = await getCourse(supabase, courseId);
    if (!course) return;
    const { doc } = await getCourseSource(supabase, course);
    if (!doc) return fail("The file for this course is gone. Delete the course and upload it again.");
    const file = await downloadFile(supabase, doc);
    if (!file) return fail("The file couldn't be downloaded. Try again.");

    const pages = await extractPages(file.bytes, doc.mime, doc.name);
    if (pages.length === 0 && !modelReadable(doc.mime))
      return fail("No text could be found in this file.");

    const plan = await planCourse({
      course,
      pages,
      file: pages.length === 0 ? file : null,
      chunked: doc.mime !== "application/pdf",
    });
    if (plan.lessons.length === 0) return fail("The tutor couldn't find anything to teach in this file.");

    const { error } = await supabase
      .from("learn_courses")
      .update({ source: pages, summary: plan.summary, error: "", updated_at: new Date().toISOString() })
      .eq("id", course.id);
    if (error) throw new Error(error.message);

    await replaceRemaining(supabase, course, plan.lessons, today);
    await supabase
      .from("learn_courses")
      .update({ status: "ready", updated_at: new Date().toISOString() })
      .eq("id", course.id);
  } catch (error) {
    console.error("[learn] build failed:", error);
    await fail(
      error instanceof UnreadableFile
        ? error.message
        : "Something went wrong while reading the file. Try again in a minute.",
    );
  }
}

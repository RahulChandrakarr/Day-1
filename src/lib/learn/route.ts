import "server-only";
import { getApiSession, jsonError } from "@/lib/ai/session";
import { getCourse, getLesson } from "./store";

const uuid = /^[0-9a-f-]{36}$/i;

// Signed-in user and the course an API route is about, or the error to send
export async function courseRequest(id: string) {
  if (!uuid.test(id)) return { error: jsonError("Not found", 404) } as const;
  const session = await getApiSession();
  if (!session) return { error: jsonError("Not signed in", 401) } as const;
  const course = await getCourse(session.supabase, id);
  if (!course) return { error: jsonError("Not found", 404) } as const;
  return { ...session, course } as const;
}

export async function lessonRequest(id: string) {
  if (!uuid.test(id)) return { error: jsonError("Not found", 404) } as const;
  const session = await getApiSession();
  if (!session) return { error: jsonError("Not signed in", 401) } as const;
  const lesson = await getLesson(session.supabase, id);
  if (!lesson) return { error: jsonError("Not found", 404) } as const;
  const course = await getCourse(session.supabase, lesson.course_id);
  if (!course) return { error: jsonError("Not found", 404) } as const;
  return { ...session, lesson, course } as const;
}

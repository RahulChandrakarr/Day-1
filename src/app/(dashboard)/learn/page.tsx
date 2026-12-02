import LearnBoard from "@/components/learn/learn-board";
import { requireProfile } from "@/lib/auth";
import { todayISO } from "@/lib/finance";
import { catchUp, getCourses, getLessons, getSubjects } from "@/lib/learn/store";
import { createClient } from "@/lib/supabase/server";

export default async function LearnPage() {
  const today = todayISO();
  const supabase = await createClient();
  // Lessons missed on earlier days move up to the next study days first
  const [{ profile }] = await Promise.all([requireProfile(), catchUp(supabase, today).catch(() => 0)]);
  const [subjects, courses, lessons] = await Promise.all([
    getSubjects(supabase),
    getCourses(supabase),
    getLessons(supabase),
  ]);
  return (
    <LearnBoard
      userId={profile.id}
      today={today}
      subjects={subjects}
      courses={courses}
      lessons={lessons}
    />
  );
}

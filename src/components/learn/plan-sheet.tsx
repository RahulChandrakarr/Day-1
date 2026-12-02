"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteCourse, refreshLearn, updateCourse } from "@/app/(dashboard)/learn/actions";
import Sheet from "@/components/ui/sheet";
import { inputClass, primaryButtonClass, quietButtonClass } from "@/components/ui/kit";
import type { LearnCourse } from "@/lib/learn/types";
import CourseFields, { type CourseFieldValues } from "./course-fields";

const IDEAS = [
  "Go slower: split the hard lessons in two",
  "Add more speaking practice",
  "Skip what I already know: the first chapter",
  "Add a review lesson every 4 days",
];

// Change a course's plan: ask the tutor in your own words, change the
// time and days, or delete it
export default function PlanSheet({
  course,
  today,
  deleteOnly = false,
}: {
  course: LearnCourse;
  today: string;
  deleteOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${quietButtonClass} h-11 rounded-full`}>
        {deleteOnly ? "Delete" : "✏️ Change plan"}
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={deleteOnly ? "Delete course" : "Change plan"} wide>
        {open && <PlanForm course={course} today={today} deleteOnly={deleteOnly} onClose={() => setOpen(false)} />}
      </Sheet>
    </>
  );
}

function PlanForm({
  course,
  today,
  deleteOnly,
  onClose,
}: {
  course: LearnCourse;
  today: string;
  deleteOnly: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [request, setRequest] = useState("");
  const [asking, setAsking] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const [values, setValues] = useState<CourseFieldValues>({
    title: course.title,
    goal: course.goal,
    instructions: course.instructions,
    minutes: course.minutes_per_day,
    weekdays: course.weekdays,
    startOn: course.start_on,
  });
  const [removeFile, setRemoveFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function ask() {
    setAsking(true);
    setError(null);
    setReply(null);
    const response = await fetch(`/api/learn/courses/${course.id}/adjust`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ request }),
    });
    const body = await response.json().catch(() => ({}));
    setAsking(false);
    if (!response.ok) return setError(body.error ?? "The plan couldn't be changed. Try again.");
    setReply(`${body.reply} (${body.lessons} lessons to go.)`);
    setRequest("");
    await refreshLearn();
    router.refresh();
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateCourse(course.id, values);
      if (!result.ok) return setError(result.error);
      router.refresh();
      onClose();
    });
  }

  function remove() {
    if (!window.confirm(`Delete "${course.title}"? Its lessons leave your plan.`)) return;
    startTransition(async () => {
      const result = await deleteCourse(course.id, removeFile);
      if (!result.ok) return setError(result.error);
      router.push("/learn");
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {!deleteOnly && (
        <>
          <section className="flex flex-col gap-3">
            <h3 className="text-[17px] font-bold">Ask your tutor</h3>
            <p className="-mt-2 text-sm text-paper/70">
              Say how you want the rest of the course to change. Finished lessons stay as they are.
            </p>
            <div className="flex flex-wrap gap-2">
              {IDEAS.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  onClick={() => setRequest(idea)}
                  className="rounded-full border border-paper/10 px-3 py-1.5 text-left text-[13px] text-paper/80 transition hover:border-ember/50"
                >
                  {idea}
                </button>
              ))}
            </div>
            <textarea
              value={request}
              maxLength={1000}
              rows={3}
              placeholder="e.g. I'm weak at prepositions. Spend three days on them before moving on."
              onChange={(e) => setRequest(e.target.value)}
              className={`${inputClass} h-auto py-3`}
            />
            <button
              type="button"
              onClick={ask}
              disabled={asking || request.trim().length < 3}
              className={primaryButtonClass}
            >
              {asking ? "Your tutor is rewriting the plan…" : "Change the plan"}
            </button>
            {reply && <p className="rounded-inset bg-moss/10 px-4 py-3 text-sm">{reply}</p>}
          </section>

          <section className="flex flex-col gap-3 border-t border-paper/10 pt-5">
            <h3 className="text-[17px] font-bold">Time and days</h3>
            <p className="-mt-2 text-sm text-paper/70">
              Lessons still to do move to fit. A new length or style rewrites lessons you haven&apos;t opened.
            </p>
            <CourseFields values={values} onChange={setValues} today={today || course.start_on} />
            <button type="button" onClick={save} disabled={pending} className={primaryButtonClass}>
              {pending ? "Saving…" : "Save and reschedule"}
            </button>
          </section>
        </>
      )}

      <section className={`flex flex-col gap-3 ${deleteOnly ? "" : "border-t border-paper/10 pt-5"}`}>
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={removeFile}
            onChange={(e) => setRemoveFile(e.target.checked)}
            className="h-5 w-5 accent-[var(--ember)]"
          />
          Also delete the file from Documents
        </label>
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          className="h-11 rounded-full border border-red-500/30 text-sm font-semibold text-red-700 dark:text-red-300"
        >
          Delete this course
        </button>
      </section>

      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}

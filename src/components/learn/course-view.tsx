"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { refreshLearn } from "@/app/(dashboard)/learn/actions";
import { documentLink } from "@/app/(dashboard)/settings/actions";
import { Card, CardList, DarkCard, SectionHead } from "@/components/ui/kit";
import { fileIcon } from "@/lib/learn/files";
import {
  courseHref,
  courseProgress,
  dayLabel,
  lessonHref,
  nextLesson,
  pagesText,
  WEEKDAY_NAMES,
  type LearnCourse,
  type LearnSubject,
  type LessonRow,
} from "@/lib/learn/types";
import PlanSheet from "./plan-sheet";

type Doc = { id: string; name: string; mime: string } | null;

export default function CourseView({
  today,
  course,
  courses,
  subjects,
  lessons,
  doc,
}: {
  today: string;
  course: LearnCourse;
  courses: LearnCourse[];
  subjects: LearnSubject[];
  lessons: LessonRow[];
  doc: Doc;
}) {
  const subject = subjects.find((s) => s.id === course.subject_id);
  return (
    <div className="flex flex-col gap-5">
      <CourseTabs courses={courses} subjects={subjects} current={course.id} />
      {course.status === "ready" ? (
        <ReadyCourse today={today} course={course} lessons={lessons} doc={doc} emoji={subject?.emoji ?? "📘"} />
      ) : (
        <Building course={course} doc={doc} today={today} />
      )}
    </div>
  );
}

// Every file is its own tab, grouped by subject
function CourseTabs({
  courses,
  subjects,
  current,
}: {
  courses: LearnCourse[];
  subjects: LearnSubject[];
  current: string;
}) {
  const ordered = subjects.flatMap((s) => courses.filter((c) => c.subject_id === s.id).map((c) => ({ c, s })));
  return (
    <nav aria-label="Your courses" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex w-max gap-1 card p-1">
        <li>
          <Link
            href="/learn"
            className="flex h-10 items-center rounded-xl px-3 text-sm font-semibold text-paper/70 hover:text-paper"
          >
            ← All
          </Link>
        </li>
        {ordered.map(({ c, s }) => {
          const active = c.id === current;
          return (
            <li key={c.id}>
              <Link
                href={courseHref(c.id)}
                aria-current={active ? "page" : undefined}
                className={`flex h-10 max-w-[14rem] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition-colors ${
                  active ? "bg-ember text-on-ember shadow-sm" : "text-paper/70 hover:text-paper"
                }`}
              >
                <span aria-hidden>{s.emoji}</span>
                <span className="truncate">{c.title}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

// Reading the file: the page checks back every few seconds until it's planned
function Building({ course, doc, today }: { course: LearnCourse; doc: Doc; today: string }) {
  const router = useRouter();
  const [retrying, setRetrying] = useState(false);
  const started = useRef(false);
  const working = course.status === "building" || course.status === "new";

  useEffect(() => {
    // A course whose build never started (the page was closed mid-upload)
    if (course.status === "new" && !started.current) {
      started.current = true;
      fetch(`/api/learn/courses/${course.id}/build`, { method: "POST" }).then(() => router.refresh());
    }
    if (!working) return;
    const timer = setInterval(() => router.refresh(), 4000);
    return () => clearInterval(timer);
  }, [course.id, course.status, working, router]);

  // Once it's planned, Plan and Overview have new tasks to show
  useEffect(() => () => void refreshLearn(), []);

  async function retry() {
    setRetrying(true);
    await fetch(`/api/learn/courses/${course.id}/build`, { method: "POST" });
    router.refresh();
    setRetrying(false);
  }

  return (
    <Card>
      <h2 className="text-[22px] font-bold">{course.title}</h2>
      {doc && (
        <p className="mt-1 text-sm text-paper/70">
          {fileIcon(doc.mime)} {doc.name}
        </p>
      )}
      {working ? (
        <div className="mt-5 flex items-start gap-3">
          <span className="mt-1.5 h-3 w-3 shrink-0 animate-pulse rounded-full bg-ember" />
          <div>
            <p className="font-semibold">Your tutor is reading the file and planning lessons…</p>
            <p className="mt-1 text-sm text-paper/70">
              A long book can take a couple of minutes. You can leave this page; the lessons will be in your plan when
              it&apos;s done.
            </p>
          </div>
        </div>
      ) : (
        <div className="mt-5">
          <p className="text-sm text-red-700 dark:text-red-300">{course.error || "Couldn't plan this course."}</p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={retry}
              disabled={retrying}
              className="h-11 rounded-full bg-ember px-5 text-sm font-semibold text-on-ember disabled:opacity-60"
            >
              {retrying ? "Starting…" : "Try again"}
            </button>
            <PlanSheet course={course} today={today} deleteOnly />
          </div>
        </div>
      )}
    </Card>
  );
}

function ReadyCourse({
  today,
  course,
  lessons,
  doc,
  emoji,
}: {
  today: string;
  course: LearnCourse;
  lessons: LessonRow[];
  doc: Doc;
  emoji: string;
}) {
  const router = useRouter();
  const [practising, setPractising] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opening, startOpening] = useTransition();
  const progress = courseProgress(lessons);
  const next = nextLesson(lessons);
  const planned = lessons.filter((l) => l.kind !== "practice");
  const coming = planned.filter((l) => !l.done).sort(byDate);
  const done = planned.filter((l) => l.done).sort(byDate).reverse();
  const practice = lessons.filter((l) => l.kind === "practice").reverse();
  const last = coming.at(-1)?.scheduled_on ?? null;
  const days =
    course.weekdays.length === 7 ? "Every day" : course.weekdays.map((d) => WEEKDAY_NAMES[d]).join(", ");

  async function practise() {
    setPractising(true);
    setError(null);
    const response = await fetch(`/api/learn/courses/${course.id}/practice`, { method: "POST" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.id) {
      setPractising(false);
      return setError(body.error ?? "The practice couldn't be written. Try again.");
    }
    router.push(lessonHref(body.id));
  }

  function openFile() {
    if (!doc) return;
    const tab = window.open("", "_blank");
    startOpening(async () => {
      const result = await documentLink(doc.id, false);
      if (!result.ok) {
        tab?.close();
        return setError(result.error);
      }
      if (tab) tab.location.href = result.url;
    });
  }

  return (
    <>
      <DarkCard>
        <div className="flex items-start gap-3">
          <span className="text-3xl" aria-hidden>
            {emoji}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[22px] font-bold leading-tight">{course.title}</h2>
            {course.summary && <p className="mt-1 text-sm opacity-80">{course.summary}</p>}
          </div>
        </div>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-paper/40">
          <div className="h-full rounded-full bg-ember" style={{ width: `${progress.percent}%` }} />
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
          <Stat label="Lessons" value={`${progress.done} of ${progress.total}`} />
          <Stat label="Average score" value={progress.average !== null ? `${progress.average}%` : "—"} />
          <Stat label="Each day" value={`${course.minutes_per_day} min · ${days}`} />
          <Stat label="Finishes" value={last ? dayLabel(last, today) : progress.total ? "Done 🎉" : "—"} />
        </dl>
        {next && (
          <Link
            href={lessonHref(next.id)}
            className="mt-4 flex min-h-12 items-center gap-3 rounded-2xl bg-paper/60 px-4 py-2.5 dark:bg-paper/30"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold uppercase tracking-wide opacity-70">
                {next.scheduled_on === today ? "Today's lesson" : `Next · ${dayLabel(next.scheduled_on!, today)}`}
              </span>
              <span className="block truncate font-semibold">
                {next.kind === "review" ? "Review: " : ""}
                {next.title}
              </span>
            </span>
            <span className="shrink-0 rounded-full bg-ember px-4 py-2 text-sm font-semibold text-on-ember">
              {next.scheduled_on === today ? "Start" : "Start early"}
            </span>
          </Link>
        )}
      </DarkCard>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={practise}
          disabled={practising}
          className="flex h-11 items-center gap-2 rounded-full bg-ember px-5 text-sm font-semibold text-on-ember disabled:opacity-60"
        >
          {practising ? "Writing your practice…" : "🎯 Practice now"}
        </button>
        <PlanSheet course={course} today={today} />
        {doc && (
          <button
            type="button"
            onClick={openFile}
            disabled={opening}
            className="card flex h-11 max-w-full items-center gap-2 px-4 text-sm font-semibold"
          >
            <span aria-hidden>{fileIcon(doc.mime)}</span>
            <span className="truncate">Open file</span>
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}

      {coming.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHead title="Coming up" aside={`${coming.length} left`} />
          <CardList>
            {coming.map((l) => (
              <LessonItem key={l.id} lesson={l} today={today} chunked={doc?.mime !== "application/pdf"} />
            ))}
          </CardList>
        </section>
      )}

      {done.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHead title="Done" aside={`${done.length}`} />
          <CardList>
            {done.map((l) => (
              <LessonItem key={l.id} lesson={l} today={today} chunked={doc?.mime !== "application/pdf"} />
            ))}
          </CardList>
        </section>
      )}

      {practice.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHead title="Practice sessions" aside={`${practice.length}`} />
          <CardList>
            {practice.map((l) => (
              <LessonItem key={l.id} lesson={l} today={today} chunked />
            ))}
          </CardList>
        </section>
      )}
    </>
  );
}

const byDate = (a: LessonRow, b: LessonRow) =>
  (a.scheduled_on ?? "9") < (b.scheduled_on ?? "9")
    ? -1
    : (a.scheduled_on ?? "9") > (b.scheduled_on ?? "9")
      ? 1
      : a.position - b.position;

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs opacity-70">{label}</dt>
      <dd className="truncate font-semibold">{value}</dd>
    </div>
  );
}

function LessonItem({ lesson, today, chunked }: { lesson: LessonRow; today: string; chunked: boolean }) {
  const when =
    lesson.kind === "practice"
      ? lesson.completed_at
        ? dayLabel(lesson.completed_at.slice(0, 10), today)
        : "Not done"
      : lesson.scheduled_on
        ? dayLabel(lesson.scheduled_on, today)
        : "Not scheduled";
  const pages = pagesText(lesson, chunked);
  return (
    <li>
      <Link href={lessonHref(lesson.id)} className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition hover:bg-paper/[0.03]">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] ${
            lesson.done ? "bg-moss text-white" : "border-[1.5px] border-paper/25"
          }`}
          aria-label={lesson.done ? "Done" : "Not done"}
        >
          {lesson.done ? "✓" : lesson.kind === "review" ? "↺" : ""}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-medium">
            {lesson.kind === "review" ? "Review: " : ""}
            {lesson.title}
          </span>
          <span className="block truncate text-xs text-paper/65">
            <span className={lesson.scheduled_on === today && !lesson.done ? "font-semibold text-ember" : ""}>{when}</span>
            {pages && ` · ${pages}`}
          </span>
        </span>
        {lesson.score !== null && (
          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${
              lesson.score >= 70 ? "bg-moss/15 text-moss" : "bg-ember/15 text-ember"
            }`}
          >
            {lesson.score}%
          </span>
        )}
      </Link>
    </li>
  );
}

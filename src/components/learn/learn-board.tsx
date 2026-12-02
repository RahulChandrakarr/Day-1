"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Card, CardGrid, DarkCard, Empty, SectionHead } from "@/components/ui/kit";
import {
  courseHref,
  courseProgress,
  dayLabel,
  lessonHref,
  nextLesson,
  type LearnCourse,
  type LearnSubject,
  type LessonRow,
} from "@/lib/learn/types";
import AddCourseSheet from "./add-course-sheet";
import SubjectSheet from "./subject-sheet";

// Learn's front page: today's lessons, subjects as chips, and a card for
// each course (one per uploaded file).
export default function LearnBoard({
  userId,
  today,
  subjects,
  courses,
  lessons,
}: {
  userId: string;
  today: string;
  subjects: LearnSubject[];
  courses: LearnCourse[];
  lessons: LessonRow[];
}) {
  const [filter, setFilter] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<LearnSubject | "new" | null>(null);

  const byCourse = useMemo(() => {
    const map = new Map<string, LessonRow[]>();
    for (const l of lessons) map.set(l.course_id, [...(map.get(l.course_id) ?? []), l]);
    return map;
  }, [lessons]);
  const subjectOf = (id: string) => subjects.find((s) => s.id === id);
  const courseOf = (id: string) => courses.find((c) => c.id === id);

  const todays = lessons.filter((l) => l.scheduled_on === today && l.kind !== "practice");
  const upcoming = courses
    .map((c) => nextLesson(byCourse.get(c.id) ?? []))
    .filter((l): l is LessonRow => Boolean(l))
    .sort((a, b) => (a.scheduled_on! < b.scheduled_on! ? -1 : 1))[0];
  const selected = filter ? subjects.find((s) => s.id === filter) ?? null : null;
  const shownSubjects = selected ? [selected] : subjects;

  return (
    <div className="flex flex-col gap-5">
      {courses.length > 0 && (
        <DarkCard>
          <p className="text-[13px] font-semibold uppercase tracking-wide opacity-70">Today</p>
          {todays.length === 0 ? (
            <p className="mt-1 text-[17px] font-semibold">
              Nothing to study today.
              {upcoming && (
                <span className="block text-sm font-normal opacity-80">
                  Next: {upcoming.title} · {dayLabel(upcoming.scheduled_on!, today)}
                </span>
              )}
            </p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {todays.map((l) => {
                const course = courseOf(l.course_id);
                return (
                  <li key={l.id}>
                    <Link href={lessonHref(l.id)} className="flex min-h-12 items-center gap-3">
                      <span className="text-2xl" aria-hidden>
                        {l.done ? "✅" : (subjectOf(course?.subject_id ?? "")?.emoji ?? "📘")}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[16px] font-semibold ${l.done ? "line-through opacity-70" : ""}`}>
                          {l.kind === "review" ? "Review: " : ""}
                          {l.title}
                        </span>
                        <span className="block truncate text-[13px] opacity-75">
                          {course?.title} · {course?.minutes_per_day} min
                          {l.score !== null ? ` · scored ${l.score}%` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-full bg-ember px-4 py-2 text-sm font-semibold text-on-ember">
                        {l.done ? "Review" : l.prepared ? "Continue" : "Start"}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </DarkCard>
      )}

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        {subjects.length > 0 && (
          <button
            type="button"
            onClick={() => setFilter(null)}
            className={`h-10 shrink-0 rounded-full px-4 text-sm font-semibold transition ${
              filter === null ? "bg-paper text-ink" : "card text-paper/75"
            }`}
          >
            All
          </button>
        )}
        {subjects.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => (filter === s.id ? setEditing(s) : setFilter(s.id))}
            title={filter === s.id ? "Tap again to edit" : undefined}
            className={`h-10 shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition ${
              filter === s.id ? "bg-paper text-ink" : "card text-paper/75"
            }`}
          >
            {s.emoji} {s.name}
            <span className="ml-1.5 opacity-60">{courses.filter((c) => c.subject_id === s.id).length}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setEditing("new")}
          className="h-10 shrink-0 whitespace-nowrap rounded-full border border-dashed border-paper/25 px-4 text-sm font-semibold text-paper/75 transition hover:border-ember/60"
        >
          + Subject
        </button>
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="ml-auto flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-ember px-4 text-sm font-semibold text-on-ember transition-colors hover:bg-ember-light"
        >
          <span className="text-lg leading-none">+</span> Add a book or file
        </button>
      </div>

      {courses.length === 0 && <HowItWorks onStart={() => setAdding(true)} />}

      {shownSubjects.map((subject) => {
        const list = courses.filter((c) => c.subject_id === subject.id);
        if (!selected && list.length === 0) return null;
        return (
          <section key={subject.id} className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <SectionHead title={`${subject.emoji} ${subject.name}`} />
              <button
                type="button"
                onClick={() => setEditing(subject)}
                aria-label={`Edit ${subject.name}`}
                className="flex h-9 w-9 items-center justify-center rounded-full text-paper/55 transition hover:bg-paper/10 hover:text-paper"
              >
                ✎
              </button>
            </div>
            {list.length === 0 ? (
              <Empty>No books or files in {subject.name} yet. Add one and your tutor will plan the lessons.</Empty>
            ) : (
              <CardGrid layout="pair">
                {list.map((course) => (
                  <CourseCard key={course.id} course={course} lessons={byCourse.get(course.id) ?? []} today={today} />
                ))}
              </CardGrid>
            )}
          </section>
        );
      })}

      <AddCourseSheet
        open={adding}
        onClose={() => setAdding(false)}
        userId={userId}
        subjects={subjects}
        subjectId={filter}
        today={today}
      />
      <SubjectSheet
        open={editing !== null}
        onClose={() => setEditing(null)}
        subject={editing === "new" ? null : editing}
        taken={subjects.map((s) => s.name.toLowerCase())}
        onSaved={(id) => setFilter(id)}
      />
    </div>
  );
}

function CourseCard({ course, lessons, today }: { course: LearnCourse; lessons: LessonRow[]; today: string }) {
  const progress = courseProgress(lessons);
  const next = nextLesson(lessons);
  const last = lessons
    .filter((l) => l.kind !== "practice" && l.scheduled_on)
    .reduce<string | null>((max, l) => (!max || l.scheduled_on! > max ? l.scheduled_on : max), null);

  return (
    <Link href={courseHref(course.id)} className="block min-w-0">
      <Card className="h-full transition hover:ring-2 hover:ring-ember/30">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-[18px] font-bold leading-snug tracking-[-0.01em]">{course.title}</h3>
          {progress.average !== null && (
            <span className="shrink-0 rounded-full bg-moss/15 px-2.5 py-1 text-xs font-semibold text-moss">
              {progress.average}% avg
            </span>
          )}
        </div>
        {course.status === "building" || course.status === "new" ? (
          <p className="mt-2 flex items-center gap-2 text-sm text-paper/72">
            <span className="h-2 w-2 animate-pulse rounded-full bg-ember" /> Reading the file and planning lessons…
          </p>
        ) : course.status === "failed" ? (
          <p className="mt-2 text-sm text-red-700 dark:text-red-300">Couldn&apos;t plan this one. Open it to try again.</p>
        ) : (
          <>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-paper/10">
              <div
                className={`h-full rounded-full ${progress.percent >= 100 ? "bg-moss" : "bg-ember"}`}
                style={{ width: `${progress.percent}%` }}
              />
            </div>
            <p className="mt-2 text-[13px] text-paper/70">
              {progress.done} of {progress.total} lessons · {course.minutes_per_day} min a day
              {last && progress.done < progress.total ? ` · ends ${dayLabel(last, today)}` : ""}
            </p>
            {next ? (
              <p className="mt-2 truncate text-sm">
                <span className="font-semibold text-ember">{dayLabel(next.scheduled_on!, today)}:</span> {next.title}
              </p>
            ) : (
              progress.total > 0 && <p className="mt-2 text-sm font-semibold text-moss">Finished. Well done!</p>
            )}
          </>
        )}
      </Card>
    </Link>
  );
}

function HowItWorks({ onStart }: { onStart: () => void }) {
  const steps = [
    ["📚", "Upload", "A PDF book, Word notes, an Excel word list, slides, even photos of pages."],
    ["🗓️", "Get a plan", "Your tutor reads it and splits it into daily lessons that fit your time."],
    ["✅", "Learn daily", "Each lesson lands in your to-dos. It teaches, then you practise and get marked."],
  ];
  return (
    <Card>
      <h2 className="text-[20px] font-bold">Learn anything, a little every day</h2>
      <ol className="mt-4 grid gap-4 sm:grid-cols-3">
        {steps.map(([emoji, title, text]) => (
          <li key={title} className="flex gap-3 sm:flex-col sm:gap-2">
            <span className="text-2xl" aria-hidden>
              {emoji}
            </span>
            <span>
              <span className="block font-semibold">{title}</span>
              <span className="block text-sm text-paper/72">{text}</span>
            </span>
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={onStart}
        className="mt-5 h-12 w-full rounded-full bg-ember text-[15px] font-semibold text-on-ember sm:w-auto sm:px-8"
      >
        Add your first book or file
      </button>
    </Card>
  );
}

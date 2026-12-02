"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { refreshLearn } from "@/app/(dashboard)/learn/actions";
import Markdown from "@/components/assistant/markdown";
import { joinSpoken, ListeningBar, MicButton, useDictation } from "@/components/journal/voice-input";
import { Card, DarkCard, inputClass, primaryButtonClass } from "@/components/ui/kit";
import type { FullLesson } from "@/lib/learn/store";
import {
  courseHref,
  dayLabel,
  lessonHref,
  type LearnCourse,
  type LessonResults,
  type Question,
  type QuestionResult,
} from "@/lib/learn/types";

type Next = { id: string; title: string; scheduled_on: string | null } | null;

// One lesson: the tutor's teaching, then practice that gets marked, and a
// place to ask the tutor about anything that isn't clear.
export default function LessonView({
  today,
  lesson,
  course,
  emoji,
  next,
}: {
  today: string;
  lesson: FullLesson;
  course: LearnCourse;
  emoji: string;
  next: Next;
}) {
  const label =
    lesson.kind === "practice" ? "Practice" : lesson.kind === "review" ? "Review" : "Lesson";
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5">
      <nav className="flex items-center gap-2 text-sm">
        <Link href={courseHref(course.id)} className="font-semibold text-ember">
          ← {emoji} {course.title}
        </Link>
      </nav>
      <header>
        <p className="text-[13px] font-semibold uppercase tracking-wide text-paper/60">
          {label}
          {lesson.scheduled_on && lesson.kind !== "practice" ? ` · ${dayLabel(lesson.scheduled_on, today)}` : ""} ·{" "}
          {course.minutes_per_day} min
        </p>
        <h2 className="mt-1 text-[28px] font-bold leading-tight tracking-[-0.02em]">{lesson.title}</h2>
      </header>
      {lesson.content ? (
        <Lesson lesson={lesson} content={lesson.content} course={course} next={next} today={today} />
      ) : (
        <Preparing lessonId={lesson.id} />
      )}
    </div>
  );
}

function Preparing({ lessonId }: { lessonId: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const started = useRef(-1);

  useEffect(() => {
    if (started.current === attempt) return;
    started.current = attempt;
    fetch(`/api/learn/lessons/${lessonId}/prepare`, { method: "POST" })
      .then(async (response) => {
        if (!response.ok) {
          const body = await response.json().catch(() => ({}));
          throw new Error(body.error ?? "Your tutor couldn't write this lesson. Try again.");
        }
        router.refresh();
      })
      .catch((e: Error) => setError(e.message));
  }, [attempt, lessonId, router]);

  return (
    <Card>
      {error ? (
        <>
          <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAttempt((a) => a + 1);
            }}
            className="mt-4 h-11 rounded-full bg-ember px-5 text-sm font-semibold text-on-ember"
          >
            Try again
          </button>
        </>
      ) : (
        <div className="flex items-start gap-3">
          <span className="mt-1.5 h-3 w-3 shrink-0 animate-pulse rounded-full bg-ember" />
          <div>
            <p className="font-semibold">Your tutor is preparing this lesson…</p>
            <p className="mt-1 text-sm text-paper/70">
              It reads the pages for today and writes the lesson and practice for you. This takes about half a minute,
              once.
            </p>
          </div>
        </div>
      )}
    </Card>
  );
}

function Lesson({
  lesson,
  content,
  course,
  next,
  today,
}: {
  lesson: FullLesson;
  content: NonNullable<FullLesson["content"]>;
  course: LearnCourse;
  next: Next;
  today: string;
}) {
  return (
    <>
      <DarkCard>
        <p className="text-[16px] leading-relaxed">{content.intro}</p>
      </DarkCard>

      {content.sections.map((section, i) => (
        <Card key={i}>
          <h3 className="text-[20px] font-bold tracking-[-0.01em]">{section.heading}</h3>
          <div className="mt-2 text-[15px] leading-relaxed">
            <Markdown>{section.body}</Markdown>
          </div>
          {section.examples.length > 0 && (
            <ul className="mt-3 flex flex-col gap-2">
              {section.examples.map((example, j) => (
                <li key={j} className="rounded-inset border-l-[3px] border-ember bg-inset px-4 py-2.5">
                  <p className="text-[15px] font-medium">{example.text}</p>
                  {example.note && <p className="mt-0.5 text-[13px] text-paper/70">{example.note}</p>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      ))}

      {content.keyPoints.length > 0 && (
        <Card>
          <h3 className="text-[17px] font-bold">Remember</h3>
          <ul className="mt-2 flex flex-col gap-1.5">
            {content.keyPoints.map((point, i) => (
              <li key={i} className="flex gap-2 text-[15px]">
                <span className="text-moss">✓</span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {content.practice.length > 0 && (
        <Practice lesson={lesson} questions={content.practice} next={next} today={today} courseId={course.id} />
      )}

      <AskTutor lessonId={lesson.id} />
    </>
  );
}

function Practice({
  lesson,
  questions,
  next,
  today,
  courseId,
}: {
  lesson: FullLesson;
  questions: Question[];
  next: Next;
  today: string;
  courseId: string;
}) {
  const router = useRouter();
  const [answers, setAnswers] = useState<string[]>(() => questions.map((_, i) => lesson.answers?.[i] ?? ""));
  const [results, setResults] = useState<LessonResults | null>(lesson.results);
  const [score, setScore] = useState<number | null>(lesson.score);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const answered = answers.filter((a) => a.trim()).length;

  const setAnswer = (i: number, value: string | ((current: string) => string)) =>
    setAnswers((current) =>
      current.map((a, j) => (j === i ? (typeof value === "function" ? value(a) : value) : a)),
    );

  async function check() {
    if (answered < questions.length && !window.confirm(`${questions.length - answered} not answered yet. Check anyway?`))
      return;
    setChecking(true);
    setError(null);
    const response = await fetch(`/api/learn/lessons/${lesson.id}/check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ answers }),
    });
    const body = await response.json().catch(() => ({}));
    setChecking(false);
    if (!response.ok) return setError(body.error ?? "Your answers couldn't be marked. Try again.");
    setResults(body.results);
    setScore(body.score);
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    // Today's to-do is ticked: pages kept in memory are fetched fresh
    await refreshLearn();
    router.refresh();
  }

  function again() {
    setResults(null);
    setScore(null);
    setAnswers(questions.map(() => ""));
    top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <section ref={top} className="flex scroll-mt-4 flex-col gap-3">
      <h3 className="text-[24px] font-bold tracking-[-0.02em]">Practice</h3>

      {results && score !== null && (
        <DarkCard>
          <div className="flex items-center gap-4">
            <span className="text-[40px] font-bold tabular-nums leading-none">{score}%</span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{results.summary}</p>
              {results.weakPoints.length > 0 && (
                <p className="mt-1 text-sm opacity-80">Work on: {results.weakPoints.join(" · ")}</p>
              )}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            {next ? (
              <Link
                href={lessonHref(next.id)}
                className="flex h-11 items-center rounded-full bg-ember px-5 text-sm font-semibold text-on-ember"
              >
                Next: {next.title.length > 32 ? `${next.title.slice(0, 30)}…` : next.title}
                {next.scheduled_on && next.scheduled_on !== today ? ` (${dayLabel(next.scheduled_on, today)})` : ""}
              </Link>
            ) : (
              <Link
                href={courseHref(courseId)}
                className="flex h-11 items-center rounded-full bg-ember px-5 text-sm font-semibold text-on-ember"
              >
                Back to the course
              </Link>
            )}
            <button
              type="button"
              onClick={again}
              className="h-11 rounded-full bg-paper/50 px-5 text-sm font-semibold dark:bg-paper/30"
            >
              Try again
            </button>
          </div>
        </DarkCard>
      )}

      <ol className="flex flex-col gap-3">
        {questions.map((q, i) => (
          <QuestionCard
            key={i}
            n={i + 1}
            question={q}
            value={answers[i]}
            onChange={(v) => setAnswer(i, v)}
            onSpoken={(spoken) => setAnswer(i, (a) => joinSpoken(a, spoken).slice(0, 2000))}
            result={results?.items[i] ?? null}
          />
        ))}
      </ol>

      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      {!results && (
        <button type="button" onClick={check} disabled={checking || answered === 0} className={primaryButtonClass}>
          {checking ? "Marking…" : `Check my answers (${answered}/${questions.length})`}
        </button>
      )}
    </section>
  );
}

function QuestionCard({
  n,
  question,
  value,
  onChange,
  onSpoken,
  result,
}: {
  n: number;
  question: Question;
  value: string;
  onChange: (value: string) => void;
  onSpoken: (spoken: string) => void;
  result: QuestionResult | null;
}) {
  const locked = result !== null;
  const tone = !result
    ? ""
    : result.correct
      ? "ring-2 ring-moss/50"
      : result.partial
        ? "ring-2 ring-[#d98e4a]/60"
        : "ring-2 ring-red-500/40";

  return (
    <li className={`card p-5 ${tone}`}>
      <p className="text-[15px] font-semibold">
        <span className="mr-1.5 text-paper/55">{n}.</span>
        {question.prompt}
      </p>

      <div className="mt-3">
        {question.kind === "choice" ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {question.options.map((option) => {
              const picked = value === option;
              const right = locked && option === question.answer;
              return (
                <button
                  key={option}
                  type="button"
                  disabled={locked}
                  aria-pressed={picked}
                  onClick={() => onChange(option)}
                  className={`min-h-11 rounded-inset px-4 py-2 text-left text-[15px] transition ${
                    right
                      ? "bg-moss/20 font-semibold"
                      : picked
                        ? locked
                          ? "bg-red-500/15"
                          : "bg-ember text-on-ember"
                        : "bg-inset hover:bg-paper/[0.08]"
                  }`}
                >
                  {option}
                </button>
              );
            })}
          </div>
        ) : question.kind === "short" ? (
          <input
            value={value}
            readOnly={locked}
            maxLength={300}
            placeholder="Your answer"
            onChange={(e) => onChange(e.target.value)}
            className={inputClass}
          />
        ) : (
          <WriteAnswer value={value} onChange={onChange} onSpoken={onSpoken} locked={locked} />
        )}
      </div>

      {result && (
        <div className="mt-3 text-sm">
          <p className={result.correct ? "font-semibold text-moss" : result.partial ? "font-semibold text-[#b8722f]" : "font-semibold text-red-700 dark:text-red-300"}>
            {result.correct ? "✓ Right" : result.partial ? "◐ Nearly" : "✗ Not quite"}
          </p>
          <p className="mt-1 text-paper/85">{result.feedback}</p>
          {result.better && (
            <p className="mt-1.5 rounded-inset bg-inset px-3 py-2">
              <span className="text-paper/60">Better: </span>
              {result.better}
            </p>
          )}
        </div>
      )}
    </li>
  );
}

// Written answers can be spoken: the mic types what you say
function WriteAnswer({
  value,
  onChange,
  onSpoken,
  locked,
}: {
  value: string;
  onChange: (value: string) => void;
  onSpoken: (spoken: string) => void;
  locked: boolean;
}) {
  const d = useDictation(onSpoken);
  return (
    <div className="flex items-start gap-2">
      <textarea
        value={value}
        readOnly={locked}
        rows={3}
        maxLength={2000}
        placeholder="Write it, or tap the mic and say it"
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} h-auto flex-1 py-3`}
      />
      {!locked && <MicButton d={d} />}
      {d.status && <ListeningBar d={d} />}
    </div>
  );
}

type Turn = { role: "user" | "assistant"; text: string };

function AskTutor({ lessonId }: { lessonId: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const d = useDictation((spoken) => setQuestion((q) => joinSpoken(q, spoken).slice(0, 1000)));

  async function ask() {
    const text = question.trim();
    if (!text || busy) return;
    const history: Turn[] = [...turns, { role: "user", text }];
    setTurns([...history, { role: "assistant", text: "" }]);
    setQuestion("");
    setBusy(true);
    try {
      const response = await fetch(`/api/learn/lessons/${lessonId}/ask`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ turns: history }),
      });
      if (!response.ok || !response.body) throw new Error();
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let answer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += decoder.decode(value, { stream: true });
        setTurns([...history, { role: "assistant", text: answer }]);
      }
    } catch {
      setTurns([...history, { role: "assistant", text: "Sorry, I couldn't answer just now. Ask again?" }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <h3 className="text-[17px] font-bold">Ask your tutor</h3>
      <p className="mt-0.5 text-sm text-paper/70">
        Stuck on something? Ask, or write a sentence and ask &ldquo;is this right?&rdquo;
      </p>
      {turns.length > 0 && (
        <div className="mt-3 flex flex-col gap-2">
          {turns.map((t, i) =>
            t.role === "user" ? (
              <p key={i} className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-ember px-4 py-2 text-[15px] text-on-ember">
                {t.text}
              </p>
            ) : (
              <div key={i} className="max-w-[95%] rounded-2xl rounded-bl-md bg-inset px-4 py-2 text-[15px]">
                {t.text ? <Markdown streaming={busy && i === turns.length - 1}>{t.text}</Markdown> : "…"}
              </div>
            ),
          )}
        </div>
      )}
      <div className="mt-3 flex items-center gap-2">
        <input
          value={question}
          maxLength={1000}
          placeholder="e.g. When do I use 'since' and 'for'?"
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && ask()}
          className={`${inputClass} flex-1`}
        />
        <MicButton d={d} quiet />
        <button
          type="button"
          onClick={ask}
          disabled={busy || !question.trim()}
          className="h-12 shrink-0 rounded-full bg-ember px-5 text-sm font-semibold text-on-ember disabled:opacity-60"
        >
          Ask
        </button>
        {d.status && <ListeningBar d={d} />}
      </div>
    </Card>
  );
}

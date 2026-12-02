"use client";

import { Field, inputClass } from "@/components/ui/kit";
import { addDays } from "@/lib/finance";
import { WEEKDAY_LETTERS, WEEKDAY_NAMES } from "@/lib/learn/types";

const MINUTES = [10, 15, 20, 30, 45, 60];

export type CourseFieldValues = {
  title: string;
  goal: string;
  instructions: string;
  minutes: number;
  weekdays: number[];
  startOn: string;
};

const chip = (on: boolean) =>
  `h-10 rounded-full text-[13px] font-semibold transition ${
    on ? "bg-ember text-on-ember" : "border border-paper/10 text-paper/75 hover:border-paper/25"
  }`;

// Name, goal, how long a day, which days, from when, and how to teach.
// Shared by "Add a book" and "Change plan".
export default function CourseFields({
  values,
  onChange,
  today,
}: {
  values: CourseFieldValues;
  onChange: (values: CourseFieldValues) => void;
  today: string;
}) {
  const set = (patch: Partial<CourseFieldValues>) => onChange({ ...values, ...patch });
  const tomorrow = addDays(today, 1);

  return (
    <div className="flex flex-col gap-4">
      <Field label="Name">
        <input
          value={values.title}
          maxLength={80}
          placeholder="e.g. My English book"
          onChange={(e) => set({ title: e.target.value })}
          className={inputClass}
        />
      </Field>

      <Field label="What do you want from it?" hint="optional">
        <textarea
          value={values.goal}
          maxLength={500}
          rows={2}
          placeholder="e.g. Speak English fluently in meetings. Focus on tenses and common phrases."
          onChange={(e) => set({ goal: e.target.value })}
          className={`${inputClass} h-auto py-3`}
        />
      </Field>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-paper/70">Time a day</span>
        <div className="grid grid-cols-6 gap-1.5">
          {MINUTES.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={values.minutes === m}
              onClick={() => set({ minutes: m })}
              className={chip(values.minutes === m)}
            >
              {m}m
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-paper/70">
          Days {values.weekdays.length === 7 ? "· every day" : `· ${values.weekdays.length} a week`}
        </span>
        <div className="grid grid-cols-7 gap-1.5">
          {WEEKDAY_LETTERS.map((letter, day) => {
            const on = values.weekdays.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                aria-label={WEEKDAY_NAMES[day]}
                onClick={() =>
                  set({
                    weekdays: on
                      ? values.weekdays.filter((d) => d !== day)
                      : [...values.weekdays, day].sort(),
                  })
                }
                className={chip(on)}
              >
                {letter}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-paper/70">Start</span>
        <div className="grid grid-cols-3 gap-1.5">
          <button type="button" onClick={() => set({ startOn: today })} className={chip(values.startOn === today)}>
            Today
          </button>
          <button type="button" onClick={() => set({ startOn: tomorrow })} className={chip(values.startOn === tomorrow)}>
            Tomorrow
          </button>
          <input
            type="date"
            aria-label="Start date"
            value={values.startOn}
            onChange={(e) => e.target.value && set({ startOn: e.target.value })}
            className={`${inputClass} h-10 px-2 text-[13px]`}
          />
        </div>
      </div>

      <Field label="How should your tutor teach?" hint="optional">
        <textarea
          value={values.instructions}
          maxLength={1000}
          rows={2}
          placeholder="e.g. Simple English with Hindi meanings for hard words. Lots of speaking practice."
          onChange={(e) => set({ instructions: e.target.value })}
          className={`${inputClass} h-auto py-3`}
        />
      </Field>
    </div>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { createCourse, saveSubject } from "@/app/(dashboard)/learn/actions";
import Sheet from "@/components/ui/sheet";
import { inputClass, primaryButtonClass } from "@/components/ui/kit";
import { ACCEPT_FILES, fileIcon, fileType, MAX_FILE_BYTES, sizeText } from "@/lib/learn/files";
import type { LearnSubject } from "@/lib/learn/types";
import { createClient } from "@/lib/supabase/client";
import CourseFields, { type CourseFieldValues } from "./course-fields";

// Upload a book or file into a subject: it's saved to Documents under the
// subject's name, and the tutor starts planning lessons from it.
export default function AddCourseSheet({
  open,
  onClose,
  userId,
  subjects,
  subjectId,
  today,
}: {
  open: boolean;
  onClose: () => void;
  userId: string;
  subjects: LearnSubject[];
  subjectId: string | null;
  today: string;
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Add a book or file" wide>
      {open && (
        <AddCourseForm
          userId={userId}
          subjects={subjects}
          startSubject={subjectId ?? subjects[0]?.id ?? null}
          today={today}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

function AddCourseForm({
  userId,
  subjects,
  startSubject,
  today,
  onClose,
}: {
  userId: string;
  subjects: LearnSubject[];
  startSubject: string | null;
  today: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ file: File; mime: string; ext: string } | null>(null);
  const [subjectId, setSubjectId] = useState<string | null>(startSubject);
  const [newSubject, setNewSubject] = useState(subjects.length === 0 ? "English" : "");
  const [values, setValues] = useState<CourseFieldValues>({
    title: "",
    goal: "",
    instructions: "",
    minutes: 20,
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    startOn: today,
  });
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);

  function pick(picked: File | undefined) {
    if (!picked) return;
    const type = fileType(picked);
    if ("error" in type) return setError(type.error ?? null);
    if (picked.size > MAX_FILE_BYTES) return setError("Files can be up to 25 MB.");
    setError(null);
    setFile({ file: picked, mime: type.mime, ext: type.ext });
    if (!values.title) setValues({ ...values, title: picked.name.replace(/\.[^.]+$/, "").slice(0, 80) });
  }

  async function submit() {
    if (!file) return setError("Choose a file first.");
    if (!subjectId && !newSubject.trim()) return setError("Pick or name a subject.");
    setError(null);
    try {
      let subject = subjectId;
      const named = subjects.find((s) => s.name.toLowerCase() === newSubject.trim().toLowerCase());
      if (named) subject = named.id;
      else if (newSubject.trim()) {
        setStep("Adding the subject…");
        const made = await saveSubject({ name: newSubject, emoji: "📘" });
        if (!made.ok) throw new Error(made.error);
        subject = made.id;
      }

      setStep("Uploading…");
      const path = `${userId}/${crypto.randomUUID()}.${file.ext}`;
      const { error: uploadError } = await createClient()
        .storage.from("documents")
        .upload(path, file.file, { contentType: file.mime });
      if (uploadError) throw new Error(uploadError.message);

      setStep("Saving…");
      const made = await createCourse({
        ...values,
        title: values.title || file.file.name,
        subjectId: subject!,
        file: { path, name: file.file.name, mime: file.mime, size: file.file.size },
      });
      if (!made.ok) throw new Error(made.error);

      // The tutor reads it in the background; the course page shows progress
      await fetch(`/api/learn/courses/${made.id}/build`, { method: "POST" }).catch(() => null);
      router.push(`/learn/${made.id}`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setStep(null);
    }
  }

  const busy = step !== null;

  return (
    <div className="flex flex-col gap-5">
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="flex min-h-28 flex-col items-center justify-center gap-1 rounded-card border border-dashed border-paper/20 px-4 py-5 text-center transition hover:border-ember/60"
      >
        <span className="text-3xl" aria-hidden>
          {file ? fileIcon(file.mime) : "⬆️"}
        </span>
        <span className="max-w-full truncate text-sm font-medium">
          {file ? file.file.name : "Choose a PDF, Word, Excel, PowerPoint or text file"}
        </span>
        <span className="text-xs text-paper/65">
          {file ? sizeText(file.file.size) : "Up to 25 MB · photos of pages work too"}
        </span>
      </button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT_FILES}
        className="hidden"
        onChange={(e) => {
          pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-paper/70">Subject · saved in Documents under this name</span>
        <div className="flex flex-wrap gap-2">
          {subjects.map((s) => {
            const on = subjectId === s.id && !newSubject.trim();
            return (
              <button
                key={s.id}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setSubjectId(s.id);
                  setNewSubject("");
                }}
                className={`h-9 rounded-full px-3 text-[13px] font-medium transition ${
                  on ? "bg-paper text-ink" : "border border-paper/10 text-paper/75"
                }`}
              >
                {s.emoji} {s.name}
              </button>
            );
          })}
        </div>
        <input
          value={newSubject}
          maxLength={40}
          placeholder={subjects.length ? "Or a new subject" : "Subject, e.g. English"}
          onChange={(e) => setNewSubject(e.target.value)}
          className={`${inputClass} mt-1`}
        />
      </div>

      <CourseFields values={values} onChange={setValues} today={today} />

      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <button type="button" onClick={submit} disabled={busy || !file} className={primaryButtonClass}>
        {step ?? "Build my lessons"}
      </button>
    </div>
  );
}

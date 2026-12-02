"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteSubject, saveSubject } from "@/app/(dashboard)/learn/actions";
import Sheet from "@/components/ui/sheet";
import { Field, inputClass, primaryButtonClass } from "@/components/ui/kit";
import type { LearnSubject } from "@/lib/learn/types";

const EMOJIS = ["📘", "🗣️", "🧮", "🔬", "🌍", "💻", "📈", "🎨", "🎵", "🧠", "✍️", "🏛️"];
const SUGGESTIONS = [
  { name: "English", emoji: "🗣️" },
  { name: "Mathematics", emoji: "🧮" },
  { name: "Science", emoji: "🔬" },
  { name: "Coding", emoji: "💻" },
  { name: "Finance", emoji: "📈" },
];

// Add a subject, or rename / delete one
export default function SubjectSheet({
  open,
  onClose,
  subject,
  taken,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  subject?: LearnSubject | null;
  taken: string[];
  onSaved?: (id: string) => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={subject ? "Edit subject" : "New subject"}>
      {/* Remounted per subject so the fields start from it */}
      {open && <SubjectForm key={subject?.id ?? "new"} subject={subject} taken={taken} onClose={onClose} onSaved={onSaved} />}
    </Sheet>
  );
}

function SubjectForm({
  subject,
  taken,
  onClose,
  onSaved,
}: {
  subject?: LearnSubject | null;
  taken: string[];
  onClose: () => void;
  onSaved?: (id: string) => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(subject?.name ?? "");
  const [emoji, setEmoji] = useState(subject?.emoji ?? "📘");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const suggestions = SUGGESTIONS.filter((s) => !taken.includes(s.name.toLowerCase()));

  function save() {
    startTransition(async () => {
      const result = await saveSubject({ id: subject?.id, name, emoji });
      if (!result.ok) return setError(result.error);
      router.refresh();
      onSaved?.(result.id);
      onClose();
    });
  }

  function remove() {
    if (!subject) return;
    if (
      !window.confirm(
        `Delete "${subject.name}" and every course in it? Their lessons leave your plan. The files stay in Documents.`,
      )
    )
      return;
    startTransition(async () => {
      const result = await deleteSubject(subject.id);
      if (!result.ok) return setError(result.error);
      router.refresh();
      onClose();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {!subject && suggestions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button
              key={s.name}
              type="button"
              onClick={() => {
                setName(s.name);
                setEmoji(s.emoji);
              }}
              className="h-9 rounded-full border border-paper/10 px-3 text-[13px] font-medium text-paper/80 transition hover:border-ember/50"
            >
              {s.emoji} {s.name}
            </button>
          ))}
        </div>
      )}
      <Field label="Name">
        <input
          value={name}
          maxLength={40}
          autoFocus={!subject}
          placeholder="e.g. English"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
          className={inputClass}
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-paper/70">Icon</span>
        <div className="grid grid-cols-6 gap-2">
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              aria-label={e}
              aria-pressed={emoji === e}
              onClick={() => setEmoji(e)}
              className={`flex h-11 items-center justify-center rounded-inset text-xl transition ${
                emoji === e ? "bg-ember/15 ring-2 ring-ember" : "bg-inset"
              }`}
            >
              {e}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <button type="button" onClick={save} disabled={pending || !name.trim()} className={primaryButtonClass}>
        {pending ? "Saving…" : subject ? "Save" : "Add subject"}
      </button>
      {subject && (
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          className="h-11 rounded-full text-sm font-semibold text-red-700 dark:text-red-300"
        >
          Delete subject
        </button>
      )}
    </div>
  );
}

import { createTextStreamResponse, streamText } from "ai";
import { jsonError } from "@/lib/ai/session";
import { answerModel, answerProviderOptions } from "@/lib/ai/models";
import { lessonRequest } from "@/lib/learn/route";

export const maxDuration = 60;

type Turn = { role: "user" | "assistant"; text: string };

// A question to the tutor about the lesson on screen
export async function POST(req: Request, ctx: RouteContext<"/api/learn/lessons/[id]/ask">) {
  const r = await lessonRequest((await ctx.params).id);
  if ("error" in r) return r.error;
  const { lesson, course } = r;
  const body = (await req.json().catch(() => ({}))) as { turns?: unknown };
  const turns = (Array.isArray(body.turns) ? body.turns : [])
    .filter(
      (t): t is Turn =>
        typeof t === "object" && t !== null && (t.role === "user" || t.role === "assistant") && typeof t.text === "string",
    )
    .slice(-10)
    .map((t) => ({ role: t.role, content: t.text.slice(0, 3000) }));
  if (turns.at(-1)?.role !== "user") return jsonError("Ask a question.", 400);

  const content = lesson.content;
  const lessonText = content
    ? [
        content.intro,
        ...content.sections.map((s) => `## ${s.heading}\n${s.body}\n${s.examples.map((e) => `- ${e.text}${e.note ? ` (${e.note})` : ""}`).join("\n")}`),
        `Key points: ${content.keyPoints.join("; ")}`,
      ].join("\n\n")
    : lesson.focus;

  const result = streamText({
    model: answerModel,
    instructions: [
      `You are the learner's private tutor for "${course.title}". They are on the lesson "${lesson.title}" and have a question about it.`,
      course.goal && `Their goal: ${course.goal}`,
      course.instructions && `How they want to be taught: ${course.instructions}`,
      "Answer clearly and briefly (under 150 words unless they ask for more), with an example. If they ask you to check something they wrote, correct it and explain the fix. Plain Markdown.",
      `<lesson>\n${lessonText.slice(0, 20000)}\n</lesson>`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    messages: turns,
    temperature: 0.4,
    maxOutputTokens: 900,
    providerOptions: answerProviderOptions,
  });
  return createTextStreamResponse({ stream: result.textStream });
}

// A closer look, asked for: someone asked to review, or the author, comments
// "verify: <concern>" on a line or a file. Before handing it to the reviewer,
// Vera looks: what the code actually does about the concern, the one to three
// places that settle it, and how much it matters (Nahuel's calls, 30 Nov
// 2026). The spot stays either way, since a person asked for it, and its
// reviewer decides. It reads the change; it never approves, blocks or runs it.

import type Anthropic from "@anthropic-ai/sdk";

export type Look = {
  title: string;
  about: string | null;
  /** Where the comment was, and who asked what. */
  file: string;
  lines: string;
  by: string;
  concern: string;
  /** The file's diff, and the pull request's other changed files. */
  diff: string;
  others?: { path: string; patch: string }[];
};
export type Finding = { answer: string; places: { file: string; lines: string }[]; risk: "high" | "medium" | "low" };

const INSTRUCTIONS = `You are Vera, a code review assistant. Someone on a pull request asked for a closer look at part of it, with a concern. Look before a reviewer does.

Answer the concern from the change itself, in at most 100 words, plainly: what the code actually does about it, and whether the concern holds. Point at lines. Only claim what the diff shows; if something isn't in it, say so.

Then name the 1 to 3 places a reviewer should check to settle it, most important first: a file from the change and a line range in its new version, as narrow as will do (a few lines, not the whole file).

Set risk: "high" when the code shows a real problem the concern points at (a bug, a missing check, a case that matters left out); "medium" when it's unclear from the code or needs a person's judgment; "low" when the code already handles it.

Never say the change is approved, correct or safe to merge: that's the reviewer's call.`;

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    answer: { type: "string" },
    places: { type: "array", items: { type: "object", properties: { file: { type: "string" }, lines: { type: "string" } }, required: ["file", "lines"], additionalProperties: false } },
    risk: { type: "string", enum: ["high", "medium", "low"] },
  },
  required: ["answer", "places", "risk"],
  additionalProperties: false,
} as const;

/** The other files' changes, in the pull request's order, up to about 30,000 characters in all. */
function otherFiles(others: { path: string; patch: string }[]): string[] {
  const out: string[] = [];
  let left = 30000;
  for (const f of others) {
    if (left <= 0) break;
    out.push(`--- ${f.path}`, f.patch.slice(0, left));
    left -= f.patch.length;
  }
  return out.length ? ["The pull request's other changed files:", "```diff", ...out, "```", ""] : [];
}

export function lookRequest(model: string, l: Look): Anthropic.MessageCreateParamsNonStreaming {
  const content = [
    `Pull request: ${l.title}`,
    ...(l.about ? [`What it does: ${l.about}`] : []),
    "",
    `${l.by} asked for a closer look at ${l.file} ${l.lines === "" ? "" : `lines ${l.lines}`}: ${l.concern}`,
    "",
    `${l.file}'s changes:`,
    "```diff",
    l.diff.slice(0, 30000),
    "```",
    "",
    ...otherFiles(l.others ?? []),
  ].join("\n");
  return {
    model,
    max_tokens: 3000,
    output_config: { effort: "medium", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
    system: [{ type: "text", text: INSTRUCTIONS, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content }],
  };
}

/** The finding, with places kept only in files the change touches (at most three). */
export function parseLook(message: Anthropic.Message, files: string[]): Finding | null {
  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") return null;
  const text = message.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text;
  try {
    const out = text ? (JSON.parse(text) as Partial<Finding>) : null;
    if (!out || typeof out.answer !== "string" || !out.answer.trim() || !["high", "medium", "low"].includes(out.risk as string)) return null;
    const places = (Array.isArray(out.places) ? out.places : [])
      .filter((p) => p && files.includes(p.file) && /\d/.test(String(p.lines)))
      .slice(0, 3)
      .map((p) => ({ file: p.file, lines: String(p.lines).replace(/^L/i, "").replace(/[–—]/g, "-") }));
    return { answer: out.answer.trim(), places, risk: out.risk! };
  } catch {
    return null;
  }
}

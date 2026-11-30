// The re-check: a reviewer said a spot Vera flagged doesn't need them
// ("skip: just a config rename"). Vera looks again with their reason and the
// change, and either agrees (the spot moves to Cleared, with their reason) or
// says in one line what still looks risky. Either way the reviewer has the
// last word: a second skip moves it anyway (Nahuel's calls, 30 Nov 2026). It
// reads the change; it never approves, blocks or runs the code.

import type Anthropic from "@anthropic-ai/sdk";

export type Recheck = {
  title: string;
  about: string | null;
  spot: { file: string; lines: string; what: string; why: string };
  /** Who asked to skip it, and why. */
  by: string;
  reason: string;
  /** The spot's file's diff in this pull request. */
  diff: string;
  /** The pull request's other changed files, so the check can follow a call into them. */
  others?: { path: string; patch: string }[];
};
export type Verdict = { agree: boolean; note: string };

const INSTRUCTIONS = `You are Vera, a code review assistant. You flagged a spot in a pull request for a reviewer to check. The reviewer says it doesn't need them, and gives a reason. Look again at the change with their reason in mind.

Agree when their reason holds for what the code shows: the change at that spot is what they say, and nothing about it needs a person's judgment (a rename, a moved line, a comment, formatting, config that nothing reads differently). Disagree only when the code shows a concrete risk their reason misses: name it in one sentence of at most 30 words, pointing at the line, so they can decide quickly.

Don't argue taste, style or "it might be worth a look". If you're unsure, agree: the reviewer read the code, and their call stands either way.`;

const OUTPUT_SCHEMA = {
  type: "object",
  properties: { agree: { type: "boolean" }, note: { type: "string" } },
  required: ["agree", "note"],
  additionalProperties: false,
} as const;

/** The other files' changes, in the pull request's order, up to about 20,000 characters in all. */
function otherFiles(others: { path: string; patch: string }[]): string[] {
  const out: string[] = [];
  let left = 20000;
  for (const f of others) {
    if (left <= 0) break;
    out.push(`--- ${f.path}`, f.patch.slice(0, left));
    left -= f.patch.length;
  }
  return out.length ? ["The pull request's other changed files:", "```diff", ...out, "```", ""] : [];
}

export function recheckRequest(model: string, r: Recheck): Anthropic.MessageCreateParamsNonStreaming {
  const content = [
    `Pull request: ${r.title}`,
    ...(r.about ? [`What it does: ${r.about}`] : []),
    "",
    `The spot you flagged: ${r.spot.file} lines ${r.spot.lines}. ${r.spot.what}. Why you flagged it: ${r.spot.why}`,
    "",
    `${r.by} says it doesn't need them: ${r.reason}`,
    "",
    "The file's changes:",
    "```diff",
    r.diff.slice(0, 30000),
    "```",
    "",
    ...otherFiles(r.others ?? []),
  ].join("\n");
  return {
    model,
    max_tokens: 2000,
    output_config: { effort: "medium", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
    system: [{ type: "text", text: INSTRUCTIONS, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content }],
  };
}

export function parseRecheck(message: Anthropic.Message): Verdict | null {
  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") return null;
  const text = message.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text;
  try {
    const out = text ? (JSON.parse(text) as Partial<Verdict>) : null;
    return out && typeof out.agree === "boolean" ? { agree: out.agree, note: String(out.note ?? "").trim() } : null;
  } catch {
    return null;
  }
}

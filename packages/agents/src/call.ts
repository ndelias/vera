// What every agent's call to Claude has in common: its instructions as a cached system prompt,
// one message with the change, and an answer as JSON in a set shape. And reading that answer.

import type Anthropic from "@anthropic-ai/sdk";

/** One agent's request. `system` is cached as one block; a list of blocks is passed as it is
 * (the Mapper caches the repo's areas after its instructions). */
export function jsonRequest(o: {
  model: string; maxTokens: number; effort: "low" | "medium" | "high";
  schema: Record<string, unknown>; system: string | Anthropic.TextBlockParam[]; user: string;
}): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: o.model,
    max_tokens: o.maxTokens,
    output_config: { effort: o.effort, format: { type: "json_schema", schema: o.schema } },
    system: typeof o.system === "string" ? [{ type: "text", text: o.system, cache_control: { type: "ephemeral" } }] : o.system,
    messages: [{ role: "user", content: o.user }],
  };
}

/** The answer's text: null when the model refused or ran out of room before finishing. */
export function answerText(message: Anthropic.Message): string | null {
  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") return null;
  return message.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text ?? null;
}

/** The answer read as JSON and checked by `shape`, which returns null for a shape it can't use.
 * Null too when there's no answer or it isn't JSON; a `shape` that throws on something odd is
 * the same as null, so a strange answer never stops a review. */
export function readJson<R>(message: Anthropic.Message, shape: (raw: any) => R | null): R | null {
  const text = answerText(message);
  if (!text) return null;
  try {
    return shape(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The answer as JSON, unchecked. */
export const parseJson = <T>(message: Anthropic.Message): T | null => readJson(message, (raw: T) => raw);

/** The pull request's other changed files, in its order, up to `budget` characters in all, so an
 * answer can follow a call into them. With `more`, a line says how many didn't fit. */
export function otherFiles(others: { path: string; patch: string }[], budget: number, more: boolean): string[] {
  const out: string[] = [];
  let left = budget;
  for (const f of others) {
    if (left <= 0) break;
    out.push(`--- ${f.path}`, f.patch.slice(0, left));
    left -= f.patch.length;
  }
  const cut = others.length - out.length / 2;
  return out.length ? ["The pull request's other changed files:", "```diff", ...out, "```", ...(more && cut > 0 ? [`(${cut} more ${cut === 1 ? "file" : "files"} not shown.)`] : []), ""] : [];
}

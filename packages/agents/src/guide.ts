// The Guide: the whole pull request as a walkthrough (Nahuel's call, 25 Nov
// 2026). Reviewers still look at nearly everything, so instead of a list of
// files, the Guide groups every change into a few steps by what it does, puts
// them in the order to read them, and explains each in a sentence or two.
//
// It only groups, orders and explains. How much care a step needs comes from
// the agents that were measured (study 08): a step holding one of the
// Briefer's places is Verify, one Triage cleared entirely is Cleared, the
// rest is Skim. It reads the change; it never runs or changes the code.

import type Anthropic from "@anthropic-ai/sdk";
import { hunksText, type Hunk } from "./triage.ts";

export type Step = { title: string; explain: string; hunks: number[] };

const V1 = `You are the Guide in Vera, a code review assistant. A reviewer is about to read this pull request. Turn it into a short walkthrough they can follow from start to finish, so they understand every part of it without getting lost.

The change is split into hunks, each marked [h<number>] with its file. Group the hunks into steps by what they do together, not by file: one step can span several files, and one file can be split across steps. Most pull requests need 2 to 6 steps; a tiny one can be a single step. Put every hunk in exactly one step.

Order the steps the way a reviewer should read them: the core change first, then what builds on it or calls it, then tests, then configuration, generated files and docs.

For each step:
- "title": what it does, starting with a verb, at most 8 words ("Applies the coupon at checkout").
- "explain": one or two plain sentences, at most 40 words: what this part does and how it connects to the rest. Say what changes in behaviour, not which lines moved. Only claim what the diff shows.
- "hunks": the hunk numbers in it.`;

// v2 (27 Nov 2026, tuned on study 09's 15 rated PRs only). v1 was 81% accurate and 80%
// clear. Its mistakes: claims wider than the code ("only", "every", "unless"), the wrong
// verb for what happens ("ignores" where it refuses), and too little room on big steps,
// where reviewers wanted what changes for callers and what can fail.
const V2 = `You are the Guide in Vera, a code review assistant. A reviewer is about to read this pull request. Turn it into a short walkthrough they can follow from start to finish, so they understand every part of it without getting lost. They will trust what you write and read less closely because of it, so every sentence must be exactly true of this code.

The change is split into hunks, each marked [h<number>] with its file. Group the hunks into steps by what they do together, not by file: one step can span several files, and one file can be split across steps. Most pull requests need 2 to 6 steps; a tiny one can be a single step. Put every hunk in exactly one step.

Order the steps the way a reviewer should read them: the core change first, then what builds on it or calls it, then tests, then configuration, generated files and docs.

For each step:
- "title": what it does, starting with a verb, at most 8 words ("Applies the coupon at checkout").
- "explain": what this part does and how it connects to the rest, in plain sentences. Say what changes in behaviour, not which lines moved.
  - For a step that changes logic, data, permissions, error handling or anything other code calls: up to 70 words. Say what it changes for callers or users, and what can now fail or behave differently (an error, an edge case, an upgrade, a retry).
  - For anything else (tests, config, docs, renames, formatting): at most 35 words.
- "hunks": the hunk numbers in it.

Be exact:
- Never claim more than the code shows. Avoid "only", "every", "all", "always", "never" and "unless" unless the diff proves them; name the specific case instead ("in full kiosk mode", "for v2 flags").
- Use the verb for what the code really does: rejects, raises, skips, filters out, clamps, retries, logs, saves. Don't soften a refusal into "ignores" or a filter into "clamps".
- For a test, say what it checks, not what the code does: "checks that updated_at moves", not "makes the state persist".
- Call routine edits what they are: reformatting, moved code or renames are "reformatting only" or "moved, unchanged", never "cleanups".
- For test fakes, mocks and fixtures, say if they share state between tests or skip what the real thing does.
- Only claim what the diff shows. If a step depends on code outside the diff, say so instead of guessing.`;

// v3 (27 Nov 2026, from study 09 round 2's clarity notes on its 15 PRs): v2 was accurate on all
// 54 steps (model-checked) and clear on 47 (Nahuel). What read unclear: test steps listing test
// names, jargon with no plain version, a change's purpose left unsaid, and an "Other changes"
// step that explained nothing (handled in the product by a second pass, see review.ts).
const V3 = V2.replace(
  `- For a test, say what it checks, not what the code does: "checks that updated_at moves", not "makes the state persist".`,
  `- For tests, say what they check and what should happen, in plain words: "checks that a repo with no new commits isn't flagged as overdue". Don't list test names or areas ("shouldResync cases", "boolean matrices"); if there are many, name the two or three that matter most and say what they prove.`,
) + `

Write for someone smart who doesn't write code every day:
- Prefer plain words. When a technical term is the right word, add what it means in a few words the first time: "an upsert (save, or update if it already exists)", "a 401 (not signed in)", "a savepoint (a checkpoint inside a transaction it can roll back to)".
- Don't refer to something no earlier step introduced ("the new argument"): say what it is.
- Say why. When the title, a comment or the code shows what a change is for (faster, safer, a bug fix, a new feature), the step that makes the main change says so in its first sentence: "To make syncing faster, commits are now saved before…".`;

// v4 (28 Nov 2026): v3's checker run on round 2's PRs found 7 of 62 steps inaccurate (v2: 0 of 54),
// 5 of them test steps that summarised past what the tests show ("other edits only adapt…").
// v4 keeps v3's plain words, the why and no unexplained steps, and describes tests only by what
// the shown test code asserts, never summarising the rest with "only".
const V4 = V3.replace(
  `- For tests, say what they check and what should happen, in plain words: "checks that a repo with no new commits isn't flagged as overdue". Don't list test names or areas ("shouldResync cases", "boolean matrices"); if there are many, name the two or three that matter most and say what they prove.`,
  `- For tests, say what the test code shown actually asserts, in plain words: "checks that a repo with no new commits isn't flagged as overdue". Describe only assertions you can see in the diff; don't infer what a test proves from its name. Don't list test names or areas ("shouldResync cases", "boolean matrices"); if there are many, name the two or three that matter most. Never sum up the rest with "only" ("other edits only add an argument"): say "other edits include…" and name them, or leave them out.`,
) + `
- Quote exact values and rules as the code states them: a pattern, a limit, a count. "names starting with use and a capital letter", not "names starting with use".`;

const INSTRUCTIONS = { v1: V1, v2: V2, v3: V3, v4: V4 } as const;
export type GuideVersion = keyof typeof INSTRUCTIONS;

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    steps: {
      type: "array",
      items: {
        type: "object",
        properties: { title: { type: "string" }, explain: { type: "string" }, hunks: { type: "array", items: { type: "integer" } } },
        required: ["title", "explain", "hunks"],
        additionalProperties: false,
      },
    },
  },
  required: ["steps"],
  additionalProperties: false,
} as const;

/** v3 is the product's: v2 (study 09: accurate 54 of 54 checked by a model, clear 47 of 54 rated by Nahuel)
 * with its unclear patterns fixed. v1 and v2 stay for the study's record.
 * `covered`: when asking again for parts left out, the steps already written, so new ones fit around them. */
export function guideRequest(model: string, title: string, hunks: Hunk[], version: GuideVersion = "v3", covered: string[] = []): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model,
    max_tokens: 16000,
    output_config: { effort: "medium", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
    system: [{ type: "text", text: INSTRUCTIONS[version], cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: (covered.length
      ? `The walkthrough already has these steps: ${covered.map((t, i) => `${i + 1}. ${t}`).join("; ")}. Group and explain only the hunks below, which those steps don't cover, as further steps.\n\n`
      : "") + hunksText(title, hunks) }],
  };
}

/** The steps, and the hunks no step took (empty when it grouped everything). Null when unusable. */
export function parseGuideParts(message: Anthropic.Message, ids: number[]): { steps: Step[]; left: number[] } | null {
  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") return null;
  const text = message.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text;
  let raw: { steps?: Step[] };
  try {
    raw = text ? (JSON.parse(text) as { steps?: Step[] }) : {};
  } catch {
    return null;
  }
  if (!Array.isArray(raw.steps) || !raw.steps.length) return null;
  const known = new Set(ids);
  const seen = new Set<number>();
  const steps = raw.steps
    .map((s) => ({
      title: String(s.title ?? "").trim(),
      explain: String(s.explain ?? "").trim(),
      hunks: (Array.isArray(s.hunks) ? s.hunks : []).filter((h) => known.has(h) && !seen.has(h) && (seen.add(h), true)),
    }))
    .filter((s) => s.hunks.length && s.title);
  const left = ids.filter((h) => !seen.has(h));
  return steps.length ? { steps, left } : null;
}

export const OTHER = { title: "Other changes", explain: "Smaller changes the walkthrough didn't group with the steps above." };

/** The steps, with every hunk in exactly one: unknown numbers dropped, a hunk named twice kept in its
 * first step, and any left out gathered in a last step so nothing goes unlisted. Null when unusable. */
export function parseGuide(message: Anthropic.Message, ids: number[]): Step[] | null {
  const parts = parseGuideParts(message, ids);
  if (!parts) return null;
  return parts.left.length ? [...parts.steps, { ...OTHER, hunks: parts.left }] : parts.steps;
}

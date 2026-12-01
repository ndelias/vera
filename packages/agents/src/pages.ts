// Which pages to photograph for a design call (Nahuel's calls, 1 Dec 2026):
// the pages of the app this change shows up on, at most three, and whether
// it's a change for phones. Runs only when Vera flagged a design call and a
// preview of the pull request exists. It reads the change; it never opens
// the pages itself (screens.ts does that).

import type Anthropic from "@anthropic-ai/sdk";

export type PagesInput = {
  title: string;
  /** The design call, as the visibility check named it. */
  design: string;
  files: { path: string; patch: string }[];
};
/** Text on screen in or next to the change: as the page shows it after the change, and before
 * (the same when this pull request didn't change it). Vera photographs around it. */
export type Mark = { now: string; was: string };
export type Pages = { pages: string[]; phone: boolean; find: Mark[] };

const INSTRUCTIONS = `You are part of Vera, a code review assistant. A pull request makes a design decision, and Vera will take screenshots of the app's preview so reviewers can see it. Pick the pages to photograph.

Give the URL paths (like "/", "/pricing" or "/settings/billing") where a person would see this change, most telling first, at most three. Work them out from the changed files: in frameworks with file-based routes (Next.js app/ or pages/, Remix, SvelteKit, Nuxt, Astro), the file's path is the page's path, with route groups like (marketing) left out. For a shared component, pick the pages that use it most visibly, from imports or names in the diff. Fill a dynamic segment like [slug] only with a value the diff or its content shows; otherwise pick a different page. If nothing shows where it appears, give "/".

Then give the text on screen that shows where the change is, so the screenshot can be taken around it: up to three short pieces of text a person would read on the page (a label, heading, button or link text), each exactly as the page shows it after the change ("now"), and as it showed before ("was": the old wording when this pull request changes it, otherwise the same text). Use only text the diff shows, preferring text that appears once on the page. For a change with no text of its own (a colour, spacing, an icon), give the nearest text the diff shows. If there is none, give an empty list.

Then say whether this is a change for phones: true only when the diff plainly targets small screens (styles for narrow widths, a mobile-only layout or component, a responsive class for small screens doing the work). A change that merely also works on phones is false.`;

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    pages: { type: "array", items: { type: "string" } },
    find: { type: "array", items: { type: "object", properties: { now: { type: "string" }, was: { type: "string" } }, required: ["now", "was"], additionalProperties: false } },
    phone: { type: "boolean" },
  },
  required: ["pages", "find", "phone"],
  additionalProperties: false,
} as const;

/** The changed files, in the pull request's order, up to about 40,000 characters in all. */
function filesText(files: { path: string; patch: string }[]): string[] {
  const out: string[] = [];
  let left = 40000;
  for (const f of files) {
    out.push(`--- ${f.path}`);
    if (left > 0) out.push(f.patch.slice(0, left));
    left -= f.patch.length;
  }
  return out;
}

export function pagesRequest(model: string, p: PagesInput): Anthropic.MessageCreateParamsNonStreaming {
  const content = [`Pull request: ${p.title}`, `The design decision: ${p.design}`, "", "Changed files:", "```diff", ...filesText(p.files), "```"].join("\n");
  return {
    model,
    max_tokens: 2000,
    output_config: { effort: "low", format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
    system: [{ type: "text", text: INSTRUCTIONS, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content }],
  };
}

/** A path on the app: starts with one "/", no host, no "..", and nothing that could break out of
 * the comment's markup (spaces, quotes, backticks, angle brackets, pipes, backslashes). */
export const isPagePath = (p: string) => /^\/(?!\/)[^\s\\`'"<>|]*$/.test(p) && !p.split(/[/?#]/).includes("..");

export function parsePages(message: Anthropic.Message): Pages | null {
  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") return null;
  const text = message.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text;
  try {
    const out = text ? (JSON.parse(text) as Partial<Pages>) : null;
    if (!out || !Array.isArray(out.pages)) return null;
    const pages = [...new Set(out.pages.filter((x): x is string => typeof x === "string").map((x) => x.trim()).filter(isPagePath))].slice(0, 3);
    // One line each, short enough to be on-screen text rather than a paragraph.
    const line = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");
    const find = (Array.isArray(out.find) ? out.find : []).map((m) => ({ now: line(m?.now), was: line(m?.was) || line(m?.now) }))
      .filter((m) => m.now && m.now.length <= 80 && m.was.length <= 80).slice(0, 3);
    return { pages: pages.length ? pages : ["/"], phone: out.phone === true, find };
  } catch {
    return null;
  }
}

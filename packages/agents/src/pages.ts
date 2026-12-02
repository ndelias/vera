// The design changes in a pull request with a design call (Nahuel's calls, 1 Dec 2026):
// up to three, each with the lines that make it, the page it shows up on and the
// text on screen next to it. Each becomes a design thread on its lines, and Vera
// photographs each one's page around that text. It runs with the review, so the
// threads open right away; the screenshots come when the preview is ready. It
// reads the change; it never opens the pages itself (screens.ts does that).

import type Anthropic from "@anthropic-ai/sdk";

/** A change Vera picked on an earlier commit, so the same one keeps its thread. */
export type Earlier = { what: string; file: string; lines: string; page: string };
export type PagesInput = {
  title: string;
  /** The design call, as the visibility check named it. */
  design: string;
  files: { path: string; patch: string }[];
  earlier?: Earlier[];
  /** Pages the team named in .vera.yml: the only ones to pick from. */
  teamPages?: string[];
};
/** Text on screen in or next to the change: as the page shows it after the change, and before
 * (the same when this pull request didn't change it). Vera photographs around it. */
export type Mark = { now: string; was: string };
/** One design change: what it is in a few words, the changed lines that make it (new-file line
 * numbers, "42" or "40-44"), its page and its text on screen. `keep`: the earlier change it is. */
export type DesignChange = Mark & { what: string; file: string; lines: string; page: string; keep?: number };
export type Pages = { pages: string[]; phone: boolean; find: Mark[]; changes: DesignChange[] };

const INSTRUCTIONS = `You are part of Vera, a code review assistant. A pull request makes a design decision. Vera opens a thread on the code for each design change, where a designer looks at screenshots of it and signs off, and takes screenshots of the app's preview around each one. List the design changes.

A design change is one thing a person would notice on screen: new wording, a new section, a different colour or spacing, a control that behaves differently. Edits that make one decision together (a component and its styles, say) are one change. Give the ones a designer should look at, most important first, at most three. For each:
- what: a caption in plain words, under ten words, like "New wording on the pricing heading".
- file and lines: the changed lines in this diff that make the change, as one line number ("42") or a range ("40-44"), using the new-file line numbers shown at the start of each line. Pick the lines a designer would read to see the decision (the wording, the style values), not imports.
- page: the URL path (like "/", "/pricing" or "/settings/billing") where a person sees it. Work it out from the changed files: in frameworks with file-based routes (Next.js app/ or pages/, Remix, SvelteKit, Nuxt, Astro), the file's path is the page's path, with route groups like (marketing) left out. For a shared component, the page that uses it most visibly, from imports or names in the diff. Fill a dynamic segment like [slug] only with a value the diff or its content shows; otherwise pick a different page. If nothing shows where it appears, give "/". If the change isn't on a page of the app at all (messages a bot or a command-line tool prints, emails, API responses, documentation), give an empty string: there's nothing to photograph.
- now and was: a short piece of text a person reads on the page in or next to the change (a label, heading, button or link text), exactly as the page shows it after the change ("now"), and as it showed before ("was": the old wording when this pull request changes it, otherwise the same text). Use only text the diff shows, preferring text that appears once on the page. For a change with no text of its own (a colour, spacing, an icon), the nearest text the diff shows. If there is none, give empty strings.
- keep: when the request lists changes picked on an earlier commit and this is one of them (the same decision, even if its lines moved or were edited since), that change's number, so its thread carries on. Otherwise -1.

Then say whether this is a change for phones: true only when the diff plainly targets small screens (styles for narrow widths, a mobile-only layout or component, a responsive class for small screens doing the work). A change that merely also works on phones is false.`;

const OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    changes: {
      type: "array",
      items: {
        type: "object",
        properties: { what: { type: "string" }, file: { type: "string" }, lines: { type: "string" }, page: { type: "string" }, now: { type: "string" }, was: { type: "string" }, keep: { type: "integer" } },
        required: ["what", "file", "lines", "page", "now", "was", "keep"],
        additionalProperties: false,
      },
    },
    phone: { type: "boolean" },
  },
  required: ["changes", "phone"],
  additionalProperties: false,
} as const;

const HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** A patch with each line the new file has numbered, so the lines named are the file's own. */
export function numbered(patch: string): string {
  let n = 0;
  return patch.split("\n").map((line) => {
    const h = HEADER.exec(line);
    if (h) {
      n = Number(h[1]);
      return line;
    }
    if (line.startsWith("-")) return `     ${line}`;
    if (line.startsWith("\\")) return line;
    return `${String(n++).padStart(4)} ${line}`;
  }).join("\n");
}

/** The changed files, in the pull request's order, up to about 40,000 characters in all. */
function filesText(files: { path: string; patch: string }[]): string[] {
  const out: string[] = [];
  let left = 40000;
  for (const f of files) {
    out.push(`--- ${f.path}`);
    const text = numbered(f.patch);
    if (left > 0) out.push(text.slice(0, left));
    left -= text.length;
  }
  return out;
}

export function pagesRequest(model: string, p: PagesInput): Anthropic.MessageCreateParamsNonStreaming {
  const earlier = p.earlier?.length
    ? ["", "Changes picked on an earlier commit (number: caption, file and lines then, page):", ...p.earlier.map((e, i) => `${i}: ${e.what} (${e.file} ${e.lines}, ${e.page})`)]
    : [];
  const team = p.teamPages?.length ? ["", `The team's pages for screenshots (pick each page from these only): ${p.teamPages.join(", ")}`] : [];
  const content = [`Pull request: ${p.title}`, `The design decision: ${p.design}`, ...earlier, ...team, "", "Changed files:", "```diff", ...filesText(p.files), "```"].join("\n");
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

/** The model's answer, kept to what's safe to use: files the pull request changes, line numbers,
 * page paths, one-line text. `files`: the changed paths; `earlier`: how many changes were listed
 * as earlier picks; `teamPages`: the team's pages, when it named some. */
export function parsePages(message: Anthropic.Message, files: string[], earlier = 0, teamPages: string[] = []): Pages | null {
  if (message.stop_reason === "refusal" || message.stop_reason === "max_tokens") return null;
  const text = message.content.find((b): b is Anthropic.TextBlock => b.type === "text")?.text;
  try {
    const out = text ? (JSON.parse(text) as { changes?: unknown; phone?: unknown }) : null;
    if (!out || !Array.isArray(out.changes)) return null;
    // One line each, short enough to be on-screen text rather than a paragraph.
    const line = (v: unknown, max: number) => {
      const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
      return s.length <= max ? s : "";
    };
    const kept = new Set<number>();
    const changes: DesignChange[] = [];
    for (const raw of out.changes as Record<string, unknown>[]) {
      const what = line(raw?.what, 100);
      const file = typeof raw?.file === "string" ? raw.file.trim() : "";
      const lines = typeof raw?.lines === "string" ? raw.lines.trim().replace(/^L/i, "").replace(/\s*[–-]\s*/, "-") : "";
      if (!what || !files.includes(file) || !/^\d+(-\d+)?$/.test(lines)) continue;
      // "" is a change that isn't on a page of the app (a bot's or a tool's messages, emails): no screenshots.
      let page = typeof raw?.page === "string" ? raw.page.trim() : "/";
      if (page && !isPagePath(page)) page = "/";
      if (page && teamPages.length && !teamPages.includes(page)) page = teamPages[0]!;
      const now = line(raw?.now, 80);
      const was = now ? line(raw?.was, 80) || now : "";
      const k = raw?.keep;
      const keep = typeof k === "number" && Number.isInteger(k) && k >= 0 && k < earlier && !kept.has(k) ? k : undefined;
      if (keep !== undefined) kept.add(keep);
      changes.push({ what, file, lines, page, now, was, ...(keep !== undefined ? { keep } : {}) });
      if (changes.length === 3) break;
    }
    const pages = [...new Set(changes.map((c) => c.page).filter(Boolean))];
    return {
      pages: pages.length ? pages : [teamPages[0] ?? "/"],
      phone: out.phone === true,
      find: changes.filter((c) => c.now).map((c) => ({ now: c.now, was: c.was })),
      changes,
    };
  } catch {
    return null;
  }
}

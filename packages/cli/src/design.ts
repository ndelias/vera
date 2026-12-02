// Design threads (Nahuel's calls, 1 Dec 2026). With a design call, each design
// change (up to three, picked by the pages step) gets a thread on the lines that
// make it, opened with the review. When the preview is ready, Vera puts that
// change's before-and-after screenshots in its thread (screens.ts); the main
// comment keeps them all. A designer replies ok in each thread; once every
// design thread has one, design is signed off. Approving, or
// `/vera sign-off design`, still covers them all at once.
//
// A later push keeps each change's thread. When it touches the thread's lines,
// the change waits again: Vera asks in that thread, and only an ok after that
// counts. Threads it didn't touch keep their ok.

import { createHash } from "node:crypto";
import type { Ask, SignoffEvent } from "@vera/rules";
import type { DesignChange } from "@vera/agents/pages";
import type { FileHunk } from "@vera/agents/triage";
import type { LineComment, NewLineComment } from "@vera/tools/github";
import { placement, verdict } from "./threads.ts";

/** A design change as Vera keeps it in its comment's record. `print`: what its thread's lines
 * said when it was last asked ("gone" once GitHub marks the thread outdated), so a push that
 * changes them is noticed. `since`: when it was asked again; only an ok after that counts. */
export type Design = { what: string; file: string; lines: string; page: string; now: string; was: string;
  thread?: number; threadUrl?: string; print?: string; since?: string };

export const DESIGN_MARK = "<!-- vera-design -->";
const SHOTS_OPEN = "<!-- vera-design-shots -->";
const SHOTS_CLOSE = "<!-- /vera-design-shots -->";
const STALE = "**No longer a design change** in Vera's latest review";
const WAITING = "_Screenshots of this change come here once this pull request's preview is ready. Without a preview, check it in the code or the app._";
/** A change that isn't on a page of the app (a bot's or a tool's messages, emails): nothing to photograph. */
const OFF_PAGE = "_This change isn't on a page of the app, so there are no screenshots: check it in the code._";
export const DESIGN_HINT = "<sub>Reply **ok** when this looks right, or say what should change; the latest answer counts. ok in every design thread signs you off as design. Approving, or `/vera sign-off design`, covers them all at once.</sub>";
/** When nobody was asked for design: the thread is for whoever shaped it. */
const NOBODY_HINT = "<sub>Nobody was asked to sign off on design, so whoever shaped it should take a look here.</sub>";
/** The reply that asks again after a push changed the change's lines. */
export const ASK_AGAIN = "<!-- vera-design-again -->";

const handle = (who: string) => who.replace(/^@/, "").toLowerCase();
const isBot = (who: string) => who.endsWith("[bot]");
const plain = (s: string) => s.replace(/</g, "&lt;").replace(/\s*\n\s*/g, " ").trim();
const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? plain(s) : `${plain(s)}.`);

/** Who is asked for design: the people and teams Vera named for it. */
export const designers = (asks: Ask[]) => [...new Set(asks.filter((a) => a.role === "design").map((a) => a.who))];

/** Points from a design thread to the screenshots the team's own tests keep, when they changed. */
export const TESTS_LINE = "Your tests' screenshots changed too: see **From your tests** in Vera's comment on this pull request.";

/** The first comment of a design thread. `shots`: that change's screenshots, once taken; `tested`:
 * the pull request changes screenshots its tests keep (test-shots.ts). */
export function designBody(d: Pick<Design, "what" | "page">, k: number, n: number, who: string[], shots?: string[], tested = false): string {
  const forWho = who.length ? ` · for ${who.join(", ")}` : "";
  return [
    DESIGN_MARK,
    `**Design ${k} of ${n}**${d.page ? ` · \`${d.page}\`` : ""}${forWho}`,
    "",
    sentence(d.what),
    "",
    SHOTS_OPEN,
    ...(shots?.length ? shots : [d.page ? WAITING : OFF_PAGE]),
    SHOTS_CLOSE,
    "",
    ...(tested ? [TESTS_LINE, ""] : []),
    who.length ? DESIGN_HINT : NOBODY_HINT,
  ].join("\n");
}

/** A thread's first comment with its screenshots swapped in, the rest as it was. */
export function withShots(body: string, shots: string[]): string {
  const a = body.indexOf(SHOTS_OPEN), b = body.indexOf(SHOTS_CLOSE);
  return a >= 0 && b > a ? `${body.slice(0, a + SHOTS_OPEN.length)}\n${shots.join("\n")}\n${body.slice(b)}` : body;
}

/** The screenshots a thread holds now, to carry over when its label is rewritten. */
export function shotsOf(body: string): string[] | null {
  const a = body.indexOf(SHOTS_OPEN), b = body.indexOf(SHOTS_CLOSE);
  if (a < 0 || b <= a) return null;
  const lines = body.slice(a + SHOTS_OPEN.length, b).split("\n").slice(1, -1);
  return lines.length === 1 && (lines[0] === WAITING || lines[0] === OFF_PAGE) ? null : lines;
}

/** A thread whose change Vera no longer picks: its label says so, its pictures and replies stay. */
export function staleDesign(body: string): string {
  if (body.includes(STALE)) return body;
  return body.split("\n").filter((l) => l !== DESIGN_HINT && l !== NOBODY_HINT)
    .map((l) => l.replace(/^\*\*Design (\d+) of (\d+)\*\*(.*)$/, (_, k, n, rest) => `~~Design ${k} of ${n}~~${rest} · ${STALE}`))
    .join("\n").trimEnd();
}

/** The text of lines `start`–`end` of a file as the pull request's diff shows them (the new side),
 * hashed: a push that edits any of them changes it. Lines the diff doesn't show are left out. */
export function printOf(patch: string | undefined, start: number, end: number): string {
  if (!patch) return "";
  const out: string[] = [];
  let n = 0;
  for (const line of patch.split("\n")) {
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (h) {
      n = Number(h[1]);
      continue;
    }
    if (line.startsWith("-") || line.startsWith("\\")) continue;
    if (n >= start && n <= end) out.push(`${n}:${line.slice(1)}`);
    n++;
  }
  return out.length ? createHash("sha256").update(out.join("\n")).digest("hex").slice(0, 16) : "";
}

/** Where a change's thread goes: its lines, inside one hunk; else the first changed line of its file. */
export function designPlacement(c: { file: string; lines: string }, hunks: FileHunk[]): { line: number; start?: number } | null {
  const at = placement(c, hunks);
  if (at) return at;
  const h = hunks.find((x) => x.path === c.file && x.changed > 0);
  if (!h) return null;
  let n = h.start;
  for (const line of h.text.split("\n").slice(1)) {
    if (line.startsWith("+")) return { line: n };
    if (!line.startsWith("-")) n++;
  }
  return null;
}

export type DesignPlan = {
  /** Each change as it will be kept, with its thread when it's carried over. */
  designs: Design[];
  /** Threads to start, for changes without one (`i`: which change). */
  start: (NewLineComment & { i: number })[];
  /** Carried-over threads whose lines this push changed: Vera asks again in each. */
  again: { i: number; thread: number }[];
  /** Vera's own threads to rewrite: current labels, or "no longer a design change". */
  edits: { id: number; body: string }[];
};

/** What this push does to the design threads. `earlier`: the changes as Vera kept them on the
 * last review; `now`: the time, for a change asked again. */
export function planDesigns(changes: DesignChange[], earlier: Design[], comments: LineComment[], hunks: FileHunk[], patches: Map<string, string>, who: string[], now: string, tested = false): DesignPlan {
  const roots = new Map(comments.filter((c) => !c.replyTo && isBot(c.who) && c.body.includes(DESIGN_MARK)).map((c) => [c.id, c]));
  const n = changes.length;
  const designs: Design[] = [];
  const start: DesignPlan["start"] = [];
  const again: DesignPlan["again"] = [];
  const edits: DesignPlan["edits"] = [];
  const carried = new Set<number>();
  changes.forEach((c, i) => {
    const base: Design = { what: c.what, file: c.file, lines: c.lines, page: c.page, now: c.now, was: c.was };
    const before = c.keep !== undefined ? earlier[c.keep] : undefined;
    const root = before?.thread ? roots.get(before.thread) : undefined;
    if (before && root) {
      carried.add(root.id);
      // GitHub marks a thread outdated (no line) once its lines change; otherwise compare what they say.
      const outdated = root.line === null && !root.onFile;
      const print = outdated ? "gone" : printOf(patches.get(root.path), root.start ?? root.line ?? 0, root.line ?? 0);
      const touched = outdated ? before.print !== "gone" : !!before.print && before.print !== "gone" && !!print && print !== before.print;
      const since = touched ? now : before.since;
      designs.push({ ...base, thread: root.id, threadUrl: root.url, ...(print ? { print } : {}), ...(since ? { since } : {}) });
      if (touched) again.push({ i, thread: root.id });
      const body = designBody(c, i + 1, n, who, shotsOf(root.body) ?? undefined, tested);
      if (body !== root.body) edits.push({ id: root.id, body });
      return;
    }
    designs.push(base);
    const at = designPlacement(c, hunks);
    if (at) {
      const print = printOf(patches.get(c.file), at.start ?? at.line, at.line);
      if (print) designs[i]!.print = print;
      start.push({ i, path: c.file, line: at.line, ...(at.start ? { start: at.start } : {}), body: designBody(c, i + 1, n, who, undefined, tested) });
    }
  });
  for (const r of roots.values()) {
    if (carried.has(r.id)) continue;
    const body = staleDesign(r.body);
    if (body !== r.body) edits.push({ id: r.id, body });
  }
  return { designs, start, again, edits };
}

/** After the threads are started: each new one's id, matched by its file and line. */
export function attach(designs: Design[], started: DesignPlan["start"], comments: LineComment[]): Design[] {
  const taken = new Set(designs.map((d) => d.thread).filter((x): x is number => !!x));
  const out = designs.map((d) => ({ ...d }));
  for (const s of started) {
    const hit = comments.filter((c) => !c.replyTo && isBot(c.who) && c.body.includes(DESIGN_MARK) && c.path === s.path && c.line === s.line && !taken.has(c.id))
      .sort((a, b) => b.id - a.id)[0];
    if (!hit) continue;
    taken.add(hit.id);
    out[s.i] = { ...out[s.i]!, thread: hit.id, threadUrl: hit.url };
  }
  return out;
}

/** The reply asking again, after a push changed a design's lines. */
export function askAgain(sha: string, who: string[]): string {
  return `${who.length ? `${who.join(", ")}: ` : ""}this changed in \`${sha.slice(0, 7)}\`, so it needs a fresh **ok**. New screenshots replace the ones above once the preview is ready.\n\n${ASK_AGAIN}`;
}

export type DesignState = { ok?: { who: string; at: string; trusted: boolean }; change?: string };

/** Where each design thread stands: the latest answer from someone it counts from (a person asked
 * for design, or, when a team was asked, anyone who can write to the repo other than the author),
 * after the change was last asked. ok signs it off; anything else from them holds it. */
export function designStates(designs: Design[], comments: LineComment[], asks: Ask[], author: string): DesignState[] {
  const asked = designers(asks);
  const people = new Set(asked.filter((w) => !w.includes("/")).map(handle));
  const team = asked.some((w) => w.includes("/"));
  const counts = (c: LineComment) => people.has(handle(c.who)) || (team && c.trusted && handle(c.who) !== handle(author));
  return designs.map((d) => {
    if (!d.thread) return {};
    const replies = comments.filter((c) => c.replyTo === d.thread && !isBot(c.who) && counts(c) && (!d.since || c.at > d.since))
      .sort((a, b) => a.at.localeCompare(b.at));
    const last = replies.at(-1);
    if (!last) return {};
    return verdict(last.body) === "verified" ? { ok: { who: last.who, at: last.at, trusted: last.trusted } } : { change: last.who };
  });
}

/** Design signed off from the threads: once every thread has an ok, as of the last one. */
export function designEvent(designs: Design[], states: DesignState[]): (SignoffEvent & { at: string })[] {
  const threads = designs.map((d, i) => [d, states[i]] as const).filter(([d]) => d.thread);
  if (!threads.length || !threads.every(([, s]) => s?.ok)) return [];
  const last = threads.map(([, s]) => s!.ok!).sort((a, b) => a.at.localeCompare(b.at)).at(-1)!;
  return [{ kind: "comment", who: last.who, roles: ["design"], trusted: last.trusted, at: last.at }];
}

/** oks Vera hasn't put a 👍 on yet, in the design threads (which reactions exist is for the caller). */
export function okReplies(designs: Design[], states: DesignState[], comments: LineComment[]): number[] {
  return designs.flatMap((d, i) => {
    const ok = states[i]?.ok;
    const c = ok && comments.find((x) => x.replyTo === d.thread && x.who === ok.who && x.at === ok.at);
    return c ? [c.id] : [];
  });
}

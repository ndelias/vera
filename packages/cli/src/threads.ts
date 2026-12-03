// Each spot to verify is a thread on its lines (Nahuel's calls, 25 Nov 2026).
// Reviewers answer in the thread: ✓ to verify, a question for Vera to answer,
// or a suggested change for the author. Someone is signed off as engineer
// once every spot of theirs has their ✓ as their latest answer.
//
// The answers are GitHub's own replies, so GitHub says who wrote each one:
// nothing Vera keeps hidden decides who verified what.

import { slackAnswerer, type SignoffEvent } from "@vera/rules";
import type { FileHunk } from "@vera/agents/triage";
import type { LineComment, NewLineComment } from "@vera/tools/github";
import type { Spot } from "./people.ts";
import { overlaps, span } from "./verify.ts";
import { sentHere } from "./signoff.ts";
import { handle, isBot, replies, roots } from "./comments.ts";
import { mdText, RISK, sentence } from "./text.ts";
import type { Sent } from "./slack.ts";

export type Verdict = "verified" | "change" | "question" | "skip" | null;
export type SpotStatus = { verified: string[]; change: string[]; asked: boolean };

const MARK = "<!-- vera-spot -->";
const NEAR = 3;

/** Where a spot's thread goes: its lines, kept inside one hunk of the diff (GitHub only
 * takes comments on lines the diff shows), or null when none of them are. */
export function placement(spot: { file: string; lines: string }, hunks: FileHunk[]): { line: number; start?: number } | null {
  const at = span(spot.lines);
  if (!at) return null;
  const h = hunks.find((x) => overlaps(x, spot.file, at));
  if (!h) return null;
  const start = Math.max(at[0], h.start);
  const line = Math.min(at[1], h.end);
  return start < line ? { line, start } : { line };
}

export function threadBody(spot: Spot, k: number, n: number): string {
  const who = spot.who.length ? ` · for ${spot.who.join(", ")}` : "";
  return [
    MARK,
    `**Verify ${k} of ${n}** · ${RISK[spot.risk]} risk${who}`,
    "",
    `${mdText(sentence(spot.what))} ${mdText(sentence(spot.why))}`,
    "",
    HINT,
  ].join("\n");
}

const HINT = "<sub>Reply **ok** (or ✓) when you've checked it · ask a question and Vera answers · suggest the change (the ± button) for the author · or reply **skip:** and why, if it doesn't need you.</sub>";
const STALE = "**No longer flagged** in Vera's latest review";
/** The last line of Vera's answer to a question in a thread: how a later run knows it was answered. */
export const ANSWER_NOTE = "<sub>Vera explains from the diff and the thread; whether it's right is your call.</sub>";

/** A thread whose spot Vera no longer flags: its label says so, the text and replies stay. */
export function staleBody(body: string): string {
  if (body.includes(STALE)) return body;
  return body
    .split("\n")
    .filter((l) => !l.startsWith("<sub>Reply "))
    .map((l) => l.replace(/^\*\*Verify (\d+) of (\d+)\*\*(.*)$/, (_, k, n, rest) => `~~Verify ${k} of ${n}~~${rest} · ${STALE}`))
    .join("\n")
    .trimEnd();
}

/** Vera's own threads to edit after a review: the ones it reused get the current spot's label
 * and text ("Verify 2 of 4 · for @ana"), and the ones whose spot is gone say they're no
 * longer flagged. Only what changed; a thread from someone else is never touched. */
export function refresh(spots: Spot[], comments: LineComment[], ids: (number | null)[]): { id: number; body: string }[] {
  // Outdated threads too (GitHub gives them no line once their code changed): they're never
  // reused, so they're only ever marked no longer flagged.
  return roots(comments, MARK).flatMap((r) => {
    const i = ids.indexOf(r.id);
    const body = i >= 0 ? threadBody(spots[i]!, i + 1, spots.length) : staleBody(r.body);
    return body === r.body ? [] : [{ id: r.id, body }];
  });
}

/** Replies Vera hasn't acted on yet, across every spot's thread: ✓ from the person asked
 * (for a 👍), suggested changes (for a 👀), and questions with no answer from Vera after
 * them (another bot reply, like a ✓ pressed in Slack, isn't an answer). A run started for one reply can be cancelled when people reply quickly (GitHub keeps
 * only the newest waiting run), so each run catches up on all of them. Which reactions
 * already exist is for the caller to check. A question from Slack arrives with its answer. */
export function pending(spots: Spot[], comments: LineComment[]): { react: { id: number; content: "+1" | "eyes" }[]; questions: { spot: number; id: number; who: string }[] } {
  const react: { id: number; content: "+1" | "eyes" }[] = [];
  const questions: { spot: number; id: number; who: string }[] = [];
  spots.forEach((s, i) => {
    if (!s.thread) return;
    const thread = replies(comments, s.thread);
    const mine = new Set(s.who.map(handle));
    thread.forEach((c, k) => {
      if (isBot(c.who)) return;
      const v = verdict(c.body);
      if (v === "verified" && mine.has(handle(c.who))) react.push({ id: c.id, content: "+1" });
      if (v === "change") react.push({ id: c.id, content: "eyes" });
      if (v === "question" && !thread.slice(k + 1).some((x) => isBot(x.who) && x.body.includes(ANSWER_NOTE))) questions.push({ spot: i, id: c.id, who: c.who });
    });
  });
  return { react, questions };
}

/** Threads Vera started before, on lines the new spot still covers, are reused, so a push
 * doesn't lose the conversation. Returns each spot's thread id, or null when it needs one. */
export function reuse(spots: Spot[], comments: LineComment[]): (number | null)[] {
  // Every thread a spot could take, best first: one on the spot's own lines before one a few lines
  // off, and the nearer to where Vera puts a spot's thread (its last line) the better. So a spot
  // never takes the thread of the spot next to it (vera#87, where it did and left that one without).
  const placed = roots(comments, MARK).filter((c) => c.line !== null);
  const pairs = spots.flatMap((s, i) => {
    const at = span(s.lines);
    if (!at) return [];
    return placed.filter((r) => r.path === s.file && r.line! >= at[0] - NEAR && r.line! <= at[1] + NEAR)
      .map((r) => ({ i, id: r.id, off: r.line! < at[0] || r.line! > at[1] ? 1 : 0, gap: Math.abs(r.line! - at[1]) }));
  }).sort((a, b) => a.off - b.off || a.gap - b.gap || a.i - b.i);
  const ids: (number | null)[] = spots.map(() => null);
  const taken = new Set<number>();
  for (const p of pairs) {
    if (ids[p.i] !== null || taken.has(p.id)) continue;
    ids[p.i] = p.id;
    taken.add(p.id);
  }
  return ids;
}

/** The threads to start for spots without one. */
export function newThreads(spots: Spot[], hunks: FileHunk[], ids: (number | null)[]): (NewLineComment & { spot: number })[] {
  return spots.flatMap((s, i) => {
    if (ids[i] !== null && ids[i] !== undefined) return [];
    const at = placement(s, hunks);
    return at ? [{ spot: i, path: s.file, line: at.line, ...(at.start ? { start: at.start } : {}), body: threadBody(s, i + 1, spots.length) }] : [];
  });
}

/** What a reply says: ✓ (verified), a suggested change, a question, or nothing Vera acts on. */
export function verdict(body: string): Verdict {
  const text = body.split("\n").filter((l) => !l.trimStart().startsWith(">") && !/^\s*<!--.*-->\s*$/.test(l)).join("\n").trim();
  const first = text.split("\n")[0]!.trim().toLowerCase();
  // A question asked in Slack, copied here with Vera's answer: a question, whatever the answer quotes.
  if (/^\*\*[\w-]+\*\* asked in slack:/.test(first)) return "question";
  // "skip: <why>": the spot doesn't need them (moves.ts), whatever the reason says.
  if (/^skip\b/.test(first)) return "skip";
  if (/```suggestion/.test(text)) return "change";
  if (/^(✓|✔|✅|👍|\+1\b|verified\b|checked\b|done\b|lgtm\b|looks good\b|looks right\b|ok\b|okay\b)/u.test(first) && !text.includes("?")) return "verified";
  if (/^(needs a change|please change|change (this|it|to)\b|should be\b)/.test(first)) return "change";
  if (text.includes("?") || /^(explain|why|what|how|can you|could you)\b/.test(first)) return "question";
  return null;
}

/** Answers from Slack, posted by the team's GitHub App (`app`), as the person who gave them:
 * only from the Slack conversation Vera's signed record (`sent`) has for that person, since
 * the server reads who a message went to from a comment anyone with write access can edit.
 * Any other stays the app's own reply, which isn't anyone's answer. */
export function fromSlack(comments: LineComment[], app: string | undefined, sent: Sent): LineComment[] {
  if (!app) return comments;
  return comments.map((c) => {
    const a = slackAnswerer(c.who, c.body, app);
    return a && sentHere(sent, a.who, a.channel) ? { ...c, who: a.who, trusted: false } : c;
  });
}

/** Each spot's answers so far, and who has verified all of theirs (handle → when).
 * `app`: the team's GitHub App for Slack (the `slack-app` input); `sent`: which Slack message
 * went to whom, as Vera signed it (slack.ts). */
export function answers(spots: Spot[], all: LineComment[], app?: string, sent: Sent = {}): { status: SpotStatus[]; verified: Record<string, string> } {
  const comments = fromSlack(all, app, sent);
  const latest = new Map<string, { v: "verified" | "change"; at: string }>();
  const status = spots.map((s, i) => {
    const out: SpotStatus = { verified: [], change: [], asked: false };
    if (!s.thread) return out;
    const mine = new Set(s.who.map(handle));
    for (const c of replies(comments, s.thread).filter((x) => !isBot(x.who))) {
      const v = verdict(c.body);
      if (v === "question") out.asked = true;
      if ((v === "verified" || v === "change") && mine.has(handle(c.who))) latest.set(`${i}:${handle(c.who)}`, { v, at: c.at });
    }
    // Cleared by its reviewer (moves.ts): done for everyone it was for, as of the move.
    if (s.cleared) for (const who of mine) latest.set(`${i}:${who}`, { v: "verified", at: s.cleared.at });
    for (const who of mine) {
      const l = latest.get(`${i}:${who}`);
      if (l?.v === "verified") out.verified.push(who);
      if (l?.v === "change") out.change.push(who);
    }
    return out;
  });
  const verified: Record<string, string> = {};
  for (const who of new Set(spots.flatMap((s) => s.who.map(handle)))) {
    const theirs = spots.map((s, i) => [s, i] as const).filter(([s]) => s.thread && s.who.some((w) => handle(w) === who));
    if (theirs.length && theirs.every(([, i]) => status[i]!.verified.includes(who))) {
      verified[who] = theirs.map(([, i]) => latest.get(`${i}:${who}`)!.at).sort().at(-1)!;
    }
  }
  return { status, verified };
}

/** Each person who verified all their spots, as an engineer sign-off at the time of their last ✓. */
export function verifiedEvents(verified: Record<string, string>, comments: LineComment[]): (SignoffEvent & { at: string })[] {
  return Object.entries(verified).map(([who, at]) => ({
    kind: "comment" as const, who, roles: ["engineer" as const], at,
    trusted: comments.some((c) => handle(c.who) === who && c.trusted),
  }));
}

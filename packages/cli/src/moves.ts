// Reviewers move things between levels (Nahuel's calls, 30 Nov 2026):
//
// - Down: the reviewer a spot is for replies "skip: <why>" in its thread.
//   Vera looks again with their reason (the Recheck agent). If it agrees, the
//   spot is cleared with their reason; if not, it says in one line what still
//   looks risky, and a second skip clears it anyway, marked as over Vera's
//   note. The author can't clear spots on their own change.
// - Up: anyone asked to review, or the author, comments "verify: <why>" on a
//   line. That comment's thread becomes a spot for whoever owns the file, and
//   their sign-off waits for their ok on it.
//
// Like the answers in threads.ts, every move is a comment GitHub vouches for,
// read again on every run: nothing Vera keeps hidden decides who moved what,
// a push keeps the moves, and Vera's replies carry a marker naming the
// comment they answer, so each is made once.

import type { Ask } from "@vera/rules";
import type { LineComment } from "@vera/tools/github";
import { labels, type Brief, type Spot } from "./people.ts";
import { fromSlack, verdict } from "./threads.ts";
import type { Sent } from "./slack.ts";

const handle = (who: string) => who.replace(/^@/, "").toLowerCase();
const at = (who: string) => `@${handle(who)}`;
const isBot = (who: string) => who.endsWith("[bot]");
const firstLine = (body: string) => body.trim().split("\n")[0]!.trim();

/** The marker on Vera's reply to a move, naming the comment it answers. */
export const moveMark = (kind: MoveReply, id: number) => `<!-- vera-move:${kind}:${id} -->`;
export type MoveReply = "agree" | "hold" | "over" | "added" | "deny" | "reason";

/** Vera's finding on a verify: (the Look agent), kept in its reply so later runs read it back:
 * the places that settle the concern and how much it matters. It only changes how the spot is
 * shown; the spot's reviewer still has to ok it. */
export type Found = { places: { file: string; lines: string }[]; risk: "high" | "medium" | "low" };
export const foundMark = (f: Found) => `<!-- vera-found:${Buffer.from(JSON.stringify(f)).toString("base64")} -->`;
export function readFound(body: string): Found | null {
  const m = /<!-- vera-found:([A-Za-z0-9+/=]+) -->/.exec(body);
  if (!m) return null;
  try {
    const f = JSON.parse(Buffer.from(m[1]!, "base64").toString("utf8")) as Found;
    return Array.isArray(f.places) && ["high", "medium", "low"].includes(f.risk) ? f : null;
  } catch {
    return null;
  }
}

/** The reason after "skip" or "verify", on one line, at most 200 characters. */
export function reasonOf(body: string, word: "skip" | "verify"): string {
  // Without Vera's own marker lines (a skip from Slack carries one) or the "from Slack" note.
  const lines = body.trim().split("\n").filter((l) => !/^\s*<!--.*-->\s*$/.test(l));
  const head = lines.join("\n").split(/\n\s*\n_From \*\*/)[0]!;
  const text = head.trim().replace(new RegExp(`^${word}\\b\\s*[:\\-–—]?\\s*`, "i"), "");
  return text.replace(/\s+/g, " ").trim().slice(0, 200);
}

export type Todo =
  /** A skip to look at again, with the model (commands/sign-off.ts), then reply "agree" or "hold". */
  | { kind: "recheck"; spot: number; id: number; thread: number; by: string; reason: string }
  /** A reply Vera owes in a thread: `mark` is moveMark(kind, id). */
  | { kind: "reply"; id: number; thread: number; mark: string; body: string }
  /** A verify: to look into (commands/sign-off.ts), then reply with what the code shows and hand it to `owners`. */
  | { kind: "look"; id: number; thread: number; file: string; lines: string; by: string; reason: string; owners: string[]; tag: string[] };

export type Context = {
  author: string;
  /** Everyone asked to review, any role. */
  asked: string[];
  /** Who checks each changed file (the brief's owners), and who checks one it doesn't list. */
  owners: Record<string, string[]>;
  fallback: string[];
  label: (file: string) => string;
  /** A file's changed lines ("12-40"), for a verify: on the whole file. */
  changed?: (file: string) => string | null;
};

/** The spots with each move applied (cleared ones marked, added ones at the end), and the
 * replies and re-checks Vera still owes. `comments`: every comment on the code. */
export function moves(spots: Spot[], comments: LineComment[], ctx: Context): { spots: Spot[]; todos: Todo[] } {
  const todos: Todo[] = [];
  const author = handle(ctx.author);
  // A team of one: when the author is the only person asked, they can clear their own spots
  // (still re-checked by Vera, and marked as the author's) rather than be stuck (Nahuel's call, 30 Nov 2026).
  const askedHandles = new Set(ctx.asked.map(handle));
  const solo = askedHandles.size === 1 && askedHandles.has(author);
  const answered = (thread: number, kind: MoveReply, id: number) =>
    comments.some((c) => (c.id === thread || c.replyTo === thread) && isBot(c.who) && c.body.includes(moveMark(kind, id)));
  const reply = (c: LineComment, thread: number, kind: MoveReply, body: string) => {
    if (!answered(thread, kind, c.id)) todos.push({ kind: "reply", id: c.id, thread, mark: moveMark(kind, c.id), body });
  };

  // Down: skips in each spot's thread, in order.
  const out = spots.map((s, i): Spot => {
    if (!s.thread || s.cleared) return s;
    const mine = new Set(s.who.map(handle));
    const thread = comments.filter((c) => c.replyTo === s.thread).sort((a, b) => a.at.localeCompare(b.at));
    let held = false;
    for (const c of thread) {
      if (isBot(c.who) || verdict(c.body) !== "skip") continue;
      const who = handle(c.who), reason = reasonOf(c.body, "skip");
      if (!reason) {
        reply(c, s.thread, "reason", "Add a reason after **skip:**, like `skip: just a rename`, so Vera can look again.");
        continue;
      }
      if (!mine.has(who) || (who === author && !solo)) {
        reply(c, s.thread, "deny", who === author
          ? "Spots on your own change are cleared by the reviewer they're for. Anyone can still ask about it or suggest a change."
          : `Only ${s.who.map(at).join(", ") || "the reviewer it's for"} can clear this spot. Anyone can still ask about it or suggest a change.`);
        continue;
      }
      const by = who === author ? `${at(who)} (author)` : at(who);
      const cleared = (over: boolean) => ({ ...s, cleared: { by, reason, over, at: c.at } });
      if (answered(s.thread, "agree", c.id)) return cleared(false);
      if (held) {
        reply(c, s.thread, "over", who === author ? `Cleared over Vera's note: ${reason}` : `@${author}, ${at(who)} cleared this spot over Vera's note: ${reason}`);
        return cleared(true);
      }
      if (answered(s.thread, "hold", c.id)) {
        held = true;
        continue;
      }
      // Not looked at yet: one re-check a spot at a time.
      todos.push({ kind: "recheck", spot: i, id: c.id, thread: s.thread, by, reason });
      return s;
    }
    return s;
  });

  // Up: "verify:" comments on lines, each its own thread.
  const asked = new Set(ctx.asked.map(handle));
  const label = new Map<string, string>();
  // On lines, or on the whole file ("Comment on file"); an outdated comment (no line) is left alone.
  for (const c of comments.filter((x) => !x.replyTo && !isBot(x.who) && (x.line !== null || x.onFile) && /^verify\b/i.test(firstLine(x.body))).sort((a, b) => a.at.localeCompare(b.at))) {
    const who = handle(c.who), reason = reasonOf(c.body, "verify");
    if (!reason) {
      reply(c, c.id, "reason", "Add a reason after **verify:**, like `verify: this changes who can refund`, so the reviewer knows what to look for.");
      continue;
    }
    if (!asked.has(who) && who !== author) {
      reply(c, c.id, "deny", "Only the people asked to review, or the author, can add a spot. Anyone can still ask about it here.");
      continue;
    }
    const owners = ctx.owners[c.path] ?? ctx.fallback;
    // Vera's look, once it has replied: the spot moves to the place that settles it, at its risk.
    const said = comments.find((x) => x.replyTo === c.id && isBot(x.who) && x.body.includes(moveMark("added", c.id)));
    const found = said ? readFound(said.body) : null;
    const place = found?.places[0];
    const file = place?.file ?? c.path;
    if (!label.has(file)) label.set(file, ctx.label(file));
    if (!label.has(c.path)) label.set(c.path, ctx.label(c.path));
    // The whole file: its changed lines, as far as Vera knows them.
    // (GitHub gives a comment on the whole file line 1, or none.)
    const lines = c.onFile || c.line === null ? ctx.changed?.(c.path) ?? String(c.line ?? 1) : c.start && c.start < c.line ? `${c.start}-${c.line}` : String(c.line);
    out.push({
      file, label: label.get(file)!, lines: place?.lines ?? lines, url: null, what: reason, why: `Added by ${at(who)}`, risk: found?.risk ?? "medium", who: owners,
      thread: c.id, threadUrl: c.url, added: { by: at(who), reason, at: c.at },
    });
    const tag = [...new Set([...owners.map(handle), ...(who === author ? [] : [author])])].filter((h) => h !== who).map((h) => `@${h}`);
    if (!said) todos.push({ kind: "look", id: c.id, thread: c.id, file: c.path, lines, by: at(who), reason, owners, tag });
  }
  return { spots: out, todos };
}

/** One line for each move, for the top of Vera's comment: who, which way, where, and why. */
export function movedLine(spots: Spot[]): string | null {
  const line = (s: Spot) => {
    const where = `\`${s.label}\` ${s.lines.startsWith("L") ? s.lines : `L${s.lines}`}`;
    if (s.cleared) return `${s.cleared.by} cleared ${where}${s.cleared.over ? " over Vera's note" : ""} (${s.cleared.reason})`;
    if (s.added) return `${s.added.by} added ${where} (${s.added.reason})`;
    return null;
  };
  const all = spots.map(line).filter((x): x is string => !!x);
  return all.length ? `**Moved by reviewers** · ${all.join(" · ").replace(/</g, "&lt;")}` : null;
}

/** A stored brief with the moves applied, and what Vera still owes. Used by both runs: the
 * review on a push, and the sign-off on a reply. Without Verify, nothing moves. */
export function live(brief: Brief, all: LineComment[], author: string, asks: Ask[], app?: string, sent: Sent = {}): { brief: Brief; todos: Todo[] } {
  if (!brief.verify) return { brief, todos: [] };
  // A skip from Slack ("Not needed") is the person's own, from the conversation Vera messaged them in.
  const comments = fromSlack(all, app, sent);
  const owners = brief.owners ?? {};
  const named = labels([...Object.keys(owners), ...brief.spots.map((s) => s.file), ...comments.map((c) => c.path)]);
  const r = moves(brief.spots, comments, {
    author,
    asked: [...new Set(asks.map((a) => a.who))],
    owners,
    fallback: [...new Set(asks.filter((a) => a.role === "engineer").map((a) => a.who))],
    label: (f) => named.get(f) ?? f,
    // A file's changed lines from the stored walkthrough ("L12–20, L40" → "12-40").
    changed: (f) => {
      const ranges = (brief.steps ?? []).flatMap((s) => s.p).filter(([file]) => file === f).map(([, , r]) => r).join(",");
      const all = (ranges.match(/\d+/g) ?? []).map(Number);
      return all.length ? (Math.min(...all) === Math.max(...all) ? String(all[0]) : `${Math.min(...all)}-${Math.max(...all)}`) : null;
    },
  });
  return { brief: { ...brief, spots: r.spots }, todos: r.todos };
}

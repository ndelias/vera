import { test } from "node:test";
import assert from "node:assert/strict";
import type { LineComment } from "@vera/tools/github";
import type { Spot } from "../src/people.ts";
import { foundMark, live, moveMark, moves, movedLine, readFound, reasonOf, type Context } from "../src/moves.ts";
import { answers } from "../src/threads.ts";

let n = 0;
const T = (h: number) => `2026-11-30T${String(h).padStart(2, "0")}:00:00Z`;
const c = (who: string, body: string, replyTo: number | null, h: number, extra: Partial<LineComment> = {}): LineComment =>
  ({ id: ++n + 500, who, body, path: "a.ts", line: 10, replyTo, trusted: true, at: T(h), url: `u${n}`, ...extra });
const spot = (thread: number, who = ["@ana"]): Spot =>
  ({ file: "a.ts", label: "a.ts", lines: "10-12", url: null, what: "Renames the refund key", why: "The refund job reads it", risk: "high", who, thread });
const ctx: Context = { author: "mira", asked: ["@ana", "@dev"], owners: { "b.ts": ["@raj"] }, fallback: ["@ana"], label: (f) => f };
const BOT = "vera-ndelias[bot]";

test("a skip and its reason, however it's written", () => {
  assert.equal(reasonOf("skip: just a rename", "skip"), "just a rename");
  assert.equal(reasonOf("Skip - moved line\nnothing else", "skip"), "moved line nothing else");
  assert.equal(reasonOf("verify:   this changes who can refund", "verify"), "this changes who can refund");
  assert.equal(reasonOf("skip", "skip"), "");
});

test("a skip from the spot's reviewer is re-checked, then cleared when Vera agrees", () => {
  const root = c(BOT, "<!-- vera-spot -->", null, 9);
  const skip = c("ana", "skip: just a rename", root.id, 10);
  const first = moves([spot(root.id)], [root, skip], ctx);
  assert.deepEqual(first.todos, [{ kind: "recheck", spot: 0, id: skip.id, thread: root.id, by: "@ana", reason: "just a rename" }]);
  assert.equal(first.spots[0]!.cleared, undefined, "not cleared until Vera has looked");
  const agree = c(BOT, `Agreed. ${moveMark("agree", skip.id)}`, root.id, 11);
  const after = moves([spot(root.id)], [root, skip, agree], ctx);
  assert.deepEqual(after.spots[0]!.cleared, { by: "@ana", reason: "just a rename", over: false, at: T(10) });
  assert.deepEqual(after.todos, []);
  // Cleared is done for her sign-off, with no ok.
  assert.ok("ana" in answers(after.spots, [root, skip, agree]).verified);
});

test("when Vera disagrees, a second skip clears it anyway, over Vera's note, and the author is told", () => {
  const root = c(BOT, "<!-- vera-spot -->", null, 9);
  const skip = c("ana", "skip: just a rename", root.id, 10);
  const hold = c(BOT, `The refund job still reads it. ${moveMark("hold", skip.id)}`, root.id, 11);
  const held = moves([spot(root.id)], [root, skip, hold], ctx);
  assert.equal(held.spots[0]!.cleared, undefined);
  assert.deepEqual(held.todos, []);
  const again = c("ana", "skip: it reads the new key too", root.id, 12);
  const over = moves([spot(root.id)], [root, skip, hold, again], ctx);
  assert.deepEqual(over.spots[0]!.cleared, { by: "@ana", reason: "it reads the new key too", over: true, at: T(12) });
  assert.equal(over.todos.length, 1);
  assert.match(over.todos[0]!.kind === "reply" ? over.todos[0]!.body : "", /^@mira, @ana cleared this spot over Vera's note: it reads the new key too$/);
});

test("only the spot's reviewer can skip it: not the author, not someone else, and not without a reason", () => {
  const root = c(BOT, "<!-- vera-spot -->", null, 9);
  const byAuthor = c("mira", "skip: I wrote it, it's fine", root.id, 10);
  const byOther = c("dev", "skip: looks fine to me", root.id, 11);
  const bare = c("ana", "skip", root.id, 12);
  const r = moves([spot(root.id, ["@ana", "@mira"])], [root, byAuthor, byOther, bare], ctx);
  assert.equal(r.spots[0]!.cleared, undefined);
  const bodies = r.todos.map((t) => (t.kind === "reply" ? `${t.id}:${t.body}` : "recheck"));
  assert.match(bodies[0]!, new RegExp(`^${byAuthor.id}:Spots on your own change are cleared by the reviewer they're for`));
  assert.match(bodies[1]!, new RegExp(`^${byOther.id}:Only @ana, @mira can clear this spot`));
  assert.match(bodies[2]!, new RegExp(`^${bare.id}:Add a reason after \\*\\*skip:\\*\\*`));
  // Answered once: with Vera's replies there, nothing is owed.
  const replies = r.todos.map((t, k) => c(BOT, `x ${t.kind === "reply" ? t.mark : ""}`, root.id, 13 + k));
  assert.deepEqual(moves([spot(root.id, ["@ana", "@mira"])], [root, byAuthor, byOther, bare, ...replies], ctx).todos, []);
});

test("verify: on a line adds a spot for whoever owns the file, and their sign-off waits for it", () => {
  const add = c("mira", "verify: this changes who can refund", null, 10, { path: "b.ts", line: 40, start: 38 });
  const r = moves([], [add], ctx);
  assert.equal(r.spots.length, 1);
  const s = r.spots[0]!;
  assert.deepEqual([s.file, s.lines, s.who, s.thread, s.added], ["b.ts", "38-40", ["@raj"], add.id, { by: "@mira", reason: "this changes who can refund", at: T(10) }]);
  // Vera owes a look before handing it over: tagging raj (who owns it), and not mira (who asked).
  assert.deepEqual(r.todos, [{ kind: "look", id: add.id, thread: add.id, file: "b.ts", lines: "38-40", by: "@mira", reason: "this changes who can refund", owners: ["@raj"], tag: ["@raj"] }]);
  // Not signed off until raj's ok on it.
  assert.ok(!("raj" in answers(r.spots, [add]).verified));
  const ok = c("raj", "ok", add.id, 11);
  assert.ok("raj" in answers(r.spots, [add, ok]).verified);
});

test("only someone asked, or the author, can add a spot; a file nobody owns goes to the fallback", () => {
  const stranger = c("zoe", "verify: risky", null, 10, { path: "b.ts" });
  const unowned = c("dev", "verify: check the retry", null, 11, { path: "c.ts" });
  const outdated = c("dev", "verify: gone", null, 12, { line: null });
  const r = moves([], [stranger, unowned, outdated], ctx);
  assert.deepEqual(r.spots.map((s) => [s.file, s.who]), [["c.ts", ["@ana"]]]);
  assert.match(r.todos[0]!.kind === "reply" ? r.todos[0]!.body : "", /^Only the people asked to review, or the author, can add a spot/);
});

test("the comment's line says who moved what, and why", () => {
  const cleared: Spot = { ...spot(1), cleared: { by: "@ana", reason: "just a rename", over: false, at: T(1) } };
  const over: Spot = { ...spot(2), label: "b.ts", lines: "4", cleared: { by: "@ana", reason: "fine", over: true, at: T(2) } };
  const added: Spot = { ...spot(3), label: "c.ts", lines: "38-40", added: { by: "@mira", reason: "who can <refund>", at: T(3) } };
  assert.equal(movedLine([cleared, over, added, spot(4)]),
    "**Moved by reviewers** · @ana cleared `a.ts` L10-12 (just a rename) · @ana cleared `b.ts` L4 over Vera's note (fine) · @mira added `c.ts` L38-40 (who can &lt;refund>)");
  assert.equal(movedLine([spot(4)]), null);
});

test("verify: on the whole file (Comment on file) adds a spot over its changed lines", () => {
  const onFile = c("mira", "verify: does this cover an expired coupon", null, 10, { path: "b.ts", line: null, onFile: true });
  const outdated = c("mira", "verify: gone", null, 11, { path: "b.ts", line: null });
  const r = moves([], [onFile, outdated], { ...ctx, changed: (f) => (f === "b.ts" ? "1-18" : null) });
  assert.deepEqual(r.spots.map((s) => [s.file, s.lines, s.who]), [["b.ts", "1-18", ["@raj"]]]);
  assert.deepEqual(moves([], [onFile], ctx).spots.map((s) => s.lines), ["1"], "without the walkthrough, its first line");
  // GitHub gives a comment on the whole file line 1: still the file's changed lines.
  const asGitHubSends = { ...onFile, line: 1 };
  assert.deepEqual(moves([], [asGitHubSends], { ...ctx, changed: () => "1-18" }).spots.map((s) => s.lines), ["1-18"]);
});

test("once Vera has looked, the added spot moves to the place that settles it, at the risk it found", () => {
  const add = c("mira", "verify: does this cover an expired coupon", null, 10, { path: "b.ts", line: 1, onFile: true });
  const found = { places: [{ file: "coupons.ts", lines: "12" }, { file: "b.ts", lines: "15-18" }], risk: "high" as const };
  const look = c(BOT, `**High risk** · Partly. ${moveMark("added", add.id)}${foundMark(found)}`, add.id, 11);
  assert.deepEqual(readFound(look.body), found);
  const r = moves([], [add, look], ctx);
  assert.deepEqual(r.todos, [], "looked at once");
  assert.deepEqual(r.spots.map((s) => [s.file, s.lines, s.risk, s.who, s.thread]), [["coupons.ts", "12", "high", ["@raj"], add.id]]);
  // A reply from before looks existed (no finding) keeps the comment's own place.
  const plain = c(BOT, `Added. ${moveMark("added", add.id)}`, add.id, 11);
  assert.deepEqual(moves([], [add, plain], { ...ctx, changed: () => "1-18" }).spots.map((s) => [s.file, s.lines, s.risk]), [["b.ts", "1-18", "medium"]]);
  assert.equal(readFound("<!-- vera-found:not-base64!! -->"), null);
});

test("a team of one: the author, as the only person asked, can clear their own spots, marked as theirs", () => {
  const root = c(BOT, "<!-- vera-spot -->", null, 9);
  const skip = c("mira", "skip: only a rename", root.id, 10);
  const solo = { ...ctx, asked: ["@mira"] };
  const r = moves([spot(root.id, ["@mira"])], [root, skip], solo);
  assert.deepEqual(r.todos, [{ kind: "recheck", spot: 0, id: skip.id, thread: root.id, by: "@mira (author)", reason: "only a rename" }], "still re-checked by Vera");
  const agree = c(BOT, `Agreed. ${moveMark("agree", skip.id)}`, root.id, 11);
  assert.equal(moves([spot(root.id, ["@mira"])], [root, skip, agree], solo).spots[0]!.cleared?.by, "@mira (author)");
  // With anyone else asked, the author still can't.
  const team = moves([spot(root.id, ["@mira", "@ana"])], [root, skip], { ...ctx, asked: ["@mira", "@ana"] });
  assert.match(team.todos[0]!.kind === "reply" ? team.todos[0]!.body : "", /^Spots on your own change are cleared by the reviewer they're for/);
});

test("a skip from Slack (Not needed) is the person's own, from the conversation Vera messaged them in", () => {
  const root = c(BOT, "<!-- vera-spot -->", null, 9);
  const fromSlack = c("vera-app[bot]", "<!-- vera-slack-answer:ana:D1 -->\nskip: only a rename\n\n_From **ana** in Slack._", root.id, 10);
  assert.equal(reasonOf(fromSlack.body, "skip"), "only a rename");
  const brief = { spots: [spot(root.id)], design: null, docs: [], verify: true };
  const asks = [{ who: "@ana", role: "engineer" as const, action: "ask" as const, why: "" }];
  const r = live(brief, [root, fromSlack], "mira", asks, "vera-app", { "@ana": { channel: "D1", ts: "1" } });
  assert.deepEqual(r.todos, [{ kind: "recheck", spot: 0, id: fromSlack.id, thread: root.id, by: "@ana", reason: "only a rename" }]);
  // From another conversation, or without the app named, it's the app's own reply: no skip.
  assert.deepEqual(live(brief, [root, fromSlack], "mira", asks, "vera-app", { "@ana": { channel: "D9", ts: "1" } }).todos, []);
  assert.deepEqual(live(brief, [root, fromSlack], "mira", asks).todos, []);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { fileHunks } from "@vera/agents/triage";
import type { LineComment } from "@vera/tools/github";
import type { Spot } from "../src/people.ts";
import { status } from "../src/signoff.ts";
import { ANSWER_NOTE, answers, newThreads, pending, placement, refresh, reuse, staleBody, threadBody, verdict, verifiedEvents } from "../src/threads.ts";

const hunks = fileHunks([{ path: "a.ts", patch: "@@ -8,4 +8,6 @@\n a\n-b\n+c\n+d\n+e\n f\n@@ -60,2 +62,2 @@\n-x\n+y" }]);
const spot = (lines: string, who: string[], thread?: number): Spot => ({ file: "a.ts", label: "a.ts", lines, url: null, what: "Applies the discount", why: "Totals can go negative", risk: "high", who, ...(thread ? { thread } : {}) });
let n = 0;
const c = (who: string, body: string, replyTo: number | null, extra: Partial<LineComment> = {}): LineComment =>
  ({ id: ++n + 100, who, body, path: "a.ts", line: 10, replyTo, trusted: true, at: `2026-11-25T1${n % 10}:00:00Z`, url: `u${n}`, ...extra });

test("a spot's thread sits on its lines, kept inside one hunk of the diff", () => {
  assert.deepEqual(placement({ file: "a.ts", lines: "10-11" }, hunks), { line: 11, start: 10 });
  assert.deepEqual(placement({ file: "a.ts", lines: "5-30" }, hunks), { line: 13, start: 8 }, "clamped to the hunk");
  assert.deepEqual(placement({ file: "a.ts", lines: "62" }, hunks), { line: 62 });
  assert.equal(placement({ file: "a.ts", lines: "30-40" }, hunks), null, "not in the diff: no thread");
  assert.equal(placement({ file: "b.ts", lines: "10" }, hunks), null);
});

test("the thread says which spot it is, for whom, and how to answer", () => {
  const body = threadBody(spot("10-12", ["@ana"]), 1, 3);
  assert.match(body, /^<!-- vera-spot -->\n\*\*Verify 1 of 3\*\* · High risk · for @ana\n\nApplies the discount\. Totals can go negative\./);
  assert.match(body, /Reply \*\*ok\*\* \(or ✓\) when you've checked it/);
});

test("a push keeps Vera's threads on spots that are still there, and starts the rest", () => {
  const mine = c("github-actions[bot]", "<!-- vera-spot -->\n**Verify 1 of 1**", null, { line: 11 });
  const notVeras = c("ana", "<!-- vera-spot --> pasted", null, { line: 62 });
  const spots = [spot("10-12", ["@ana"]), spot("62", ["@ana"])];
  const ids = reuse(spots, [mine, notVeras]);
  assert.deepEqual(ids, [mine.id, null]);
  assert.deepEqual(newThreads(spots, hunks, ids).map((t) => [t.spot, t.line]), [[1, 62]]);
});

test("a spot keeps its own thread, even when the spot before it is a few lines away", () => {
  // Its own ids, so the other tests' reply times stay as they are.
  const root = (id: number, line: number): LineComment => ({ id, who: "github-actions[bot]", body: "<!-- vera-spot -->", path: "a.ts", line, replyTo: null, trusted: true, at: "2026-11-25T10:00:00Z", url: `r${id}` });
  // vera#87: a spot at 79-103 took the thread at 76, which belonged to the spot at 57-76.
  const at76 = root(9076, 76);
  assert.deepEqual(reuse([spot("79-103", ["@ana"]), spot("57-76", ["@ana"])], [at76]), [null, at76.id]);
  // Overlapping spots: each takes the thread at its own last line.
  const at25 = root(9025, 25), at30 = root(9030, 30);
  assert.deepEqual(reuse([spot("10-30", ["@ana"]), spot("20-25", ["@ana"])], [at25, at30]), [at30.id, at25.id]);
  // A thread a few lines off is still reused when no spot sits on it.
  const at9 = root(9009, 9);
  assert.deepEqual(reuse([spot("10-12", ["@ana"])], [at9]), [at9.id]);
});

test("replies read as ✓, a change, a question, or nothing", () => {
  for (const b of ["✓", "✅ checked", "LGTM", "Verified, thanks", "looks good", "👍", "ok", "OK!", "checked", "done"]) assert.equal(verdict(b), "verified", b);
  assert.equal(verdict("```suggestion\nif (total < 0) total = 0\n```"), "change");
  assert.equal(verdict("Needs a change: clamp at zero"), "change");
  for (const b of ["Why does this skip the cache?", "explain the retry", "ok but what about admins?"]) assert.equal(verdict(b), "question", b);
  assert.equal(verdict("> ✓\nnice refactor"), null, "quoted text doesn't count");
  assert.equal(verdict("<!-- vera-slack-answer:ana:D1 -->\n**ana** asked in Slack:\n\n> what could break?\n\n**Vera:** a ```suggestion block still returns change."), "question", "a question from Slack, whatever Vera's answer quotes");
});

test("someone is signed off once their latest answer on every spot of theirs is ✓", () => {
  const spots = [spot("10-12", ["@ana", "@ben"], 1), spot("62", ["@ana"], 2)];
  const replies = [
    c("ana", "✓", 1),
    c("ana", "Needs a change: clamp it", 2),
    c("ben", "✓", 1),
    c("cy", "✓", 2), // not asked for this spot
    c("ana", "Why is this here?", 2),
  ];
  let a = answers(spots, replies);
  assert.deepEqual(a.status.map((x) => [x.verified, x.change, x.asked]), [[["ana", "ben"], [], false], [[], ["ana"], true]]);
  assert.deepEqual(Object.keys(a.verified), ["ben"]);

  a = answers(spots, [...replies, c("ana", "✓ fixed now", 2)]);
  assert.deepEqual(Object.keys(a.verified).sort(), ["ana", "ben"]);
  const asks = [{ who: "@ana", role: "engineer" as const, action: "ask" as const, why: "owns A" }];
  assert.equal(status(asks, "cy", [], [], "<!-- vera-review -->", verifiedEvents(a.verified, replies)).roles[0]?.by, "@ana");
});

test("a ✓ from Vera's own account, or on a spot with no thread, counts for nothing", () => {
  const spots = [spot("10-12", ["@ana"], 1), spot("30", ["@ana"])];
  const a = answers(spots, [c("github-actions[bot]", "✓", 1)]);
  assert.deepEqual(a.status[0]?.verified, []);
  assert.deepEqual(a.verified, {});
});

test("a review again: kept threads get the current label, the others say they're no longer flagged", () => {
  const kept = c("vera-ndelias[bot]", threadBody(spot("10-12", []), 1, 4), null, { line: 11 });
  const gone = c("vera-ndelias[bot]", threadBody(spot("40", []), 4, 4), null, { line: 40 });
  const human = c("ana", "<!-- vera-spot --> pasted", null, { line: 70 });
  const reply = c("ana", "✓", kept.id);
  const outdated = c("vera-ndelias[bot]", threadBody(spot("28", []), 4, 4), null, { line: null });
  const spots = [spot("10-12", ["@ana"]), spot("62", ["@ana"])];
  const edits = refresh(spots, [kept, gone, human, reply, outdated], [kept.id, null]);
  assert.deepEqual(edits.map((e) => e.id), [kept.id, gone.id, outdated.id], "never someone else's comment, never a reply");
  assert.match(edits[2]!.body, /^~~Verify 4 of 4~~ · High risk · \*\*No longer flagged\*\*/m, "an outdated thread (its code changed) is marked too");
  assert.match(edits[0]!.body, /\*\*Verify 1 of 2\*\* · High risk · for @ana/);
  assert.match(edits[1]!.body, /^~~Verify 4 of 4~~ · High risk · \*\*No longer flagged\*\* in Vera's latest review$/m);
  assert.match(edits[1]!.body, /Applies the discount\. Totals can go negative\./, "the text stays");
  assert.ok(!edits[1]!.body.includes("Reply **ok**"), "no prompt to answer a spot that's gone");
  assert.equal(staleBody(edits[1]!.body), edits[1]!.body, "marked once");
  const again = refresh(spots, [{ ...kept, body: edits[0]!.body }, { ...gone, body: edits[1]!.body }], [kept.id, null]);
  assert.deepEqual(again, [], "nothing to edit the second time");
});

test("each run catches up on replies whose own run was cancelled", () => {
  const at = (h: number) => ({ at: `2026-11-25T${String(h).padStart(2, "0")}:00:00Z` });
  const root = c("vera-ndelias[bot]", "<!-- vera-spot -->", null, at(10));
  const ok = c("ana", "ok", root.id, at(11));
  const notAsked = c("raj", "✓", root.id, at(12));
  const q1 = c("ana", "why can it go negative?", root.id, at(13));
  const answered = c("vera-ndelias[bot]", `Because…\n\n${ANSWER_NOTE}`, root.id, at(14));
  const q2 = c("raj", "what about refunds?", root.id, at(15));
  const change = c("raj", "```suggestion\nx\n```", root.id, at(16));
  const fromSlack = c("vera-ndelias[bot]", "**ana** asked in Slack:\n\n> why?", root.id, at(17));
  const q3 = c("raj", "is this covered by a test?", root.id, at(18));
  const slackOk = c("vera-ndelias[bot]", "<!-- vera-slack-answer:ana:D1 -->\n✓ verified in Slack", root.id, at(19));
  const todo = pending([spot("10-12", ["@ana"], root.id), spot("62", ["@ana"])], [root, ok, notAsked, q1, answered, q2, change, fromSlack, q3, slackOk]);
  assert.deepEqual([...todo.react].sort((a, b) => a.id - b.id), [{ id: ok.id, content: "+1" }, { id: change.id, content: "eyes" }], "👍 only for the person asked");
  assert.deepEqual(todo.questions.map((q) => q.id), [q2.id, q3.id], "a question Vera already answered, or one from Slack, isn't asked again");
  assert.ok(todo.questions.some((q) => q.id === q3.id), "a ✓ pressed in Slack after a question isn't an answer to it");
});

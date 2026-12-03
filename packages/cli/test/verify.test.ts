import { test } from "node:test";
import assert from "node:assert/strict";
import { createTrace } from "@vera/core";
import { fileHunks } from "@vera/agents/triage";
import { toMarkdown } from "../src/markdown.ts";
import { readBrief } from "../src/people.ts";
import type { Review } from "../src/review.ts";
import { headline, span, verifyView, walkthrough } from "../src/verify.ts";
import { sealFor } from "../src/sealed.ts";

const SEAL = sealFor("sk-test", { owner: "o", repo: "r", number: 1 });

const files = [
  { path: "src/cart.ts", patch: "@@ -8,4 +8,6 @@\n a\n-b\n+c\n+d\n+e\n f\n@@ -60,2 +62,2 @@\n-x\n+y" },
  { path: "src/cart.test.ts", patch: "@@ -1,2 +1,3 @@\n a\n+expect(total).toBe(9)\n b" },
  { path: "yarn.lock", patch: "@@ -1,3 +1,3 @@\n-a@1\n+a@2\n z" },
  { path: "docs/coupons.md", patch: "@@ -0,0 +1,2 @@\n+# Coupons\n+Apply one at checkout." },
];
const hunks = fileHunks(files);
// h0 cart L8-13 (spot), h1 cart L62-63, h2 test, h3 lockfile, h4 docs
const skips = [
  { hunk: 3, reason: "lockfile" as const, note: "bumps a" },
  { hunk: 4, reason: "docs" as const, note: "new coupons page" },
  { hunk: 0, reason: "formatting" as const, note: "the Briefer's spot wins" },
];

const base: Review = {
  pull: { ref: { owner: "o", repo: "r", number: 1, url: "u" }, title: "t", body: "", baseRef: "main", headSha: "abc", author: "ben",
    files: files.map((f) => ({ ...f, status: "modified", additions: 3, deletions: 1 })), commitMessages: [] },
  ownership: { source: ".vera.yml", areas: [], people: [] },
  areas: { teams: [] },
  design: { visible: false, confidence: "high", what: "No design decision" },
  brief: { summary: "Adds coupons.", places: [{ file: "src/cart.ts", lines: "10-12", what: "Applies the discount", why: "A negative total is possible", risk: "high" }] },
  exam: null,
  triage: { hunks, skips },
  ai: [],
  plan: { asks: [{ who: "@ana", role: "engineer", action: "ask", why: "owns Checkout" }], notes: [] },
  trace: createTrace(),
};

test("a spot's lines come from the Briefer's range, however it's written", () => {
  assert.deepEqual(span("180-207"), [180, 207]);
  assert.deepEqual(span("L180–207"), [180, 207]);
  assert.deepEqual(span("42"), [42, 42]);
  assert.equal(span("near the top"), null);
});

test("spots are Verify, cleared hunks are Cleared, and the rest is Also changed", () => {
  const v = verifyView(hunks, skips, [{ file: "src/cart.ts", lines: "10-12" }], (f) => f, () => null);
  assert.equal(v.total, 11);
  assert.equal(v.spotLines, 2); // +d and +e; line 12 is unchanged
  assert.deepEqual(v.also.map((r) => [r.file, r.ranges, r.lines]), [["src/cart.ts", "L62–63", 2], ["src/cart.test.ts", "L1–3", 1]]);
  assert.deepEqual(v.cleared.map((r) => [r.file, r.reason, r.engineersOnly]), [["yarn.lock", "lockfile", false], ["docs/coupons.md", "docs", true]]);
  assert.equal(v.clearedLines, 4);
});

test("spot lines count only changed lines, once, so they never pass the total", () => {
  // vera-setup-test#5: 3 changed lines, spots at 12, 29 and 29-31 once read "5 of 3".
  const wf = fileHunks([{ path: "vera.yml", patch: "@@ -9,6 +9,7 @@ on:\n   x:\n     y\n permissions:\n+  id-token: write\n   contents: read\n   a: b\n   c: d\n@@ -25,6 +26,6 @@ jobs:\n     runs-on: u\n     timeout: 5\n     steps:\n-      - uses: v1\n+      - uses: v2\n         with:\n           key: k\n" }]);
  const v = verifyView(wf, [], [{ file: "vera.yml", lines: "12" }, { file: "vera.yml", lines: "29" }, { file: "vera.yml", lines: "29-31" }], (f) => f, () => null);
  assert.equal(v.total, 3);
  assert.equal(v.spotLines, 3);
  // A range of unchanged lines has nothing to count.
  assert.equal(verifyView(wf, [], [{ file: "vera.yml", lines: "30-31" }], (f) => f, () => null).spotLines, 0);
  assert.equal(headline({ total: 3, spotLines: 0, clearedLines: 0, triaged: true }, 1), "**Verify 1 spot** · 3 changed lines");
  assert.equal(headline({ total: 3, spotLines: 0, clearedLines: 1, triaged: true }, 1), "**Verify 1 spot** · 1 of 3 changed lines cleared by Vera");
  assert.equal(headline({ total: 3, spotLines: 3, clearedLines: 0, triaged: true }, 3), "**Verify 3 spots** (3 of 3 changed lines)");
});

test("when Triage gives no answer, nothing is cleared and the headline says so", () => {
  const md = toMarkdown({ ...base, triage: { hunks, skips: null } }, SEAL);
  assert.match(md, /\*\*Verify 1 spot\*\* \(2 lines\) · Vera couldn't clear anything this time/);
  assert.ok(!md.includes("Cleared by Vera"));
});

test("with nothing cleared, the headline gives the spots' share of the change, not 0 cleared", () => {
  const md = toMarkdown({ ...base, triage: { hunks, skips: [] } }, SEAL);
  assert.match(md, /^\*\*Verify 1 spot\*\* \(2 of 11 changed lines\)$/m);
  assert.ok(!md.includes("0 of 11"));
});

test("the comment: Vera's header, the headline, what it does, the engineer's spots, then Also changed and Cleared", () => {
  const md = toMarkdown({ ...base, triage: { hunks, skips, about: "Adds coupons to the cart. Totals can't go below zero." } }, SEAL);
  assert.match(md, /^<picture>.*vera-lockup\.png" height="26" alt="Vera"><\/picture>$/m);
  assert.match(md, /^\*\*Verify 1 spot\*\* \(2 lines\) · 4 of 11 changed lines cleared by Vera$/m);
  assert.match(md, /^\*\*What this change does:\*\* Adds coupons to the cart\. Totals can't go below zero\.$/m);
  assert.match(md, /\*\*Engineering · verify in each thread\*\*\n\n- <picture>.*alt="High"><\/picture> \[`cart\.ts` L10-12\]\(.*\) · Applies the discount\. \*\*to verify\*\*$/m);
  assert.ok(!md.includes("| Look at | Why |"), "no table when the spots are threads");
  assert.match(md, /ok on all of yours signs you off as engineer/);
  const order = ["#### @ana", "<summary><b>Also changed</b> · 3 lines in 2 files", "<summary><b>Cleared by Vera</b> · 4 lines in 2 files", "How Vera decided"].map((x) => md.indexOf(x));
  assert.ok(!order.includes(-1), String(order));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(md, /\| Docs \(for engineers\) · new coupons page \|/);
  assert.equal(readBrief(md, SEAL)?.verify, true);
});

test("with threads, each spot links to its thread and shows where its person is", () => {
  const comments = [
    { id: 7, who: "github-actions[bot]", body: "<!-- vera-spot -->", path: "src/cart.ts", line: 12, replyTo: null, trusted: false, at: "1", url: "https://github.com/o/r/pull/1#discussion_r7" },
    { id: 8, who: "ana", body: "✓", path: "src/cart.ts", line: 12, replyTo: 7, trusted: true, at: "2", url: "u8" },
  ];
  const md = toMarkdown(base, SEAL, undefined, undefined, { comments, ids: [7] });
  assert.match(md, /\[`cart\.ts` L10-12\]\(https:\/\/github\.com\/o\/r\/pull\/1#discussion_r7 "src\/cart\.ts"\) · Applies the discount\. \*\*✓ verified\*\*$/m);
  assert.equal(readBrief(md, SEAL)?.spots[0]?.thread, 7);
});

test("without the switch, the comment is as before", () => {
  const { triage: _, ...off } = base;
  const md = toMarkdown(off, SEAL);
  assert.ok(md.includes("| Look at | Why |"));
  assert.ok(!md.includes("Verify 1 spot") && !md.includes("vera-lockup"));
});

// h0 cart L8-13 (the spot), h1 cart L62-63, h2 test, h3 lockfile (cleared), h4 docs (cleared for engineers)
const steps = [
  { title: "Applies the coupon", explain: "Takes the discount off the total.", hunks: [0, 1] },
  { title: "Tests the discount", explain: "Checks a nine-pound total.", hunks: [2] },
  { title: "Updates the lockfile and docs", explain: "Bumps a and documents coupons.", hunks: [3, 4] },
];

test("a step is Verify when it holds a spot, Cleared when Triage cleared all of it, and Skim otherwise", () => {
  const w = walkthrough(hunks, skips, steps, [{ file: "src/cart.ts", lines: "10-12" }], (f) => f, () => null);
  assert.deepEqual(w.map((s) => [s.title, s.level, s.lines, s.spots]), [["Applies the coupon", "verify", 6, [0]], ["Tests the discount", "skim", 1, []], ["Updates the lockfile and docs", "cleared", 4, []]]);
  assert.deepEqual(w[2]!.why, [{ label: "yarn.lock", reason: "Lockfile" }, { label: "docs/coupons.md", reason: "Docs" }]);
});

test("the comment walks through every step in order, in place of Also changed and Cleared", () => {
  const comments = [{ id: 7, who: "vera-ndelias[bot]", body: "<!-- vera-spot -->", path: "src/cart.ts", line: 12, replyTo: null, trusted: false, at: "1", url: "https://github.com/o/r/pull/1#discussion_r7" }];
  const md = toMarkdown({ ...base, triage: { hunks, skips, steps } }, SEAL, undefined, undefined, { comments, ids: [7] });
  assert.match(md, /^#### Walkthrough · 3 steps · 1 to verify · 1 to skim · 1 cleared$/m);
  assert.match(md, /^\*\*1\. Applies the coupon\*\* · \*\*Verify\*\* in \[its thread\]\(https:\/\/github\.com\/o\/r\/pull\/1#discussion_r7\)\nTakes the discount off the total\.\n<sub>.*`cart\.ts`.* L8–13, L62–63 · 6 lines<\/sub>$/m);
  assert.match(md, /^\*\*2\. Tests the discount\*\* · Skim$/m);
  assert.match(md, /^\*\*3\. Updates the lockfile and docs\*\* · Cleared: `yarn\.lock` lockfile; `coupons\.md` docs$/m);
  assert.ok(!md.includes("<b>Also changed</b>") && !md.includes("<b>Cleared by Vera</b>"));
  assert.deepEqual(readBrief(md, SEAL)?.walk, { steps: 3, verify: 1, skim: 1, cleared: 1 });
});

test("without a walkthrough (the Guide gave no answer), Also changed and Cleared are back", () => {
  const md = toMarkdown({ ...base, triage: { hunks, skips, steps: null } }, SEAL);
  assert.ok(md.includes("<b>Also changed</b>") && !md.includes("#### Walkthrough"));
});

test("reviewers' moves show in the comment: the headline, who moved what, the walkthrough, and a reply redraws them", async () => {
  const { fileLink } = await import("../src/markdown.ts");
  const { withSection } = await import("../src/comments.ts");
  const { live } = await import("../src/moves.ts");
  const { headlineFor, loadSteps, movedSteps, walkthroughSection } = await import("../src/verify.ts");
  const { moveMark } = await import("../src/moves.ts");
  const root = { id: 7, who: "vera-ndelias[bot]", body: "<!-- vera-spot -->", path: "src/cart.ts", line: 12, replyTo: null, trusted: false, at: "1", url: "https://github.com/o/r/pull/1#discussion_r7" };
  const r = { ...base, triage: { hunks, skips, steps } };
  // Before any move: the stored record has what a reply needs to redraw.
  const md = toMarkdown(r, SEAL, undefined, undefined, { comments: [root], ids: [7] });
  const stored = readBrief(md, SEAL)!;
  assert.deepEqual(stored.owners, { "src/cart.ts": ["@ana"], "src/cart.test.ts": ["@ana"], "yarn.lock": ["@ana"], "docs/coupons.md": ["@ana"] });
  assert.deepEqual(stored.head, { total: 11, spotLines: 2, clearedLines: 4, triaged: true });
  assert.equal(stored.steps?.length, 3);
  assert.match(md, /<!-- vera-head -->\n\*\*Verify 1 spot\*\* \(2 lines\) · 4 of 11 changed lines cleared by Vera\n<!-- \/vera-head -->/);
  assert.match(md, /<!-- vera-walk -->\n#### Walkthrough/);

  // Ana skips her spot, Vera agrees; ben adds one on the test file.
  const skip = { ...root, id: 8, who: "ana", body: "skip: only a rounding helper moved", replyTo: 7, at: "2" };
  const agree = { ...root, id: 9, body: `Agreed. ${moveMark("agree", 8)}`, replyTo: 7, at: "3" };
  const add = { ...root, id: 10, who: "ben", body: "verify: does this test the negative total", path: "src/cart.test.ts", line: 2, at: "4", url: "https://github.com/o/r/pull/1#discussion_r10" };
  const comments = [root, skip, agree, add];
  const after = toMarkdown(r, SEAL, undefined, undefined, { comments, ids: [7] });
  assert.match(after, /<!-- vera-head -->\n\*\*Verify 1 spot\*\* \(1 cleared and 1 added by reviewers\) · 4 of 11 changed lines cleared by Vera/);
  assert.match(after, /\*\*Moved by reviewers\*\* · @ana cleared `cart\.ts` L10-12 \(only a rounding helper moved\) · @ben added `cart\.test\.ts` L2 \(does this test the negative total\)/);
  assert.match(after, /\*\*cleared by @ana\*\*/);
  assert.match(after, /^\*\*1\. Applies the coupon\*\* · Cleared by @ana: only a rounding helper moved$/m);
  assert.match(after, /^\*\*2\. Tests the discount\*\* · \*\*Verify\*\* in \[its thread\]\(https:\/\/github\.com\/o\/r\/pull\/1#discussion_r10\)$/m);
  assert.deepEqual(readBrief(after, SEAL)!.spots.map((s) => s.file), ["src/cart.ts"], "the record keeps the Briefer's spots; moves are read from GitHub each time");

  // A reply redraws the same parts from the record alone, without the agents.
  const lv = live(stored, comments, "ben", base.plan.asks).brief;
  let redrawn = withSection(md, "head", [headlineFor(stored.head!, lv.spots)]);
  redrawn = withSection(redrawn, "walk", walkthroughSection(movedSteps(loadSteps(stored.steps!, (f, l) => fileLink({ owner: "o", repo: "r", number: 1 }, f, l)), lv.spots), lv.spots).slice(0, -1));
  const part = (s: string, name: string) => s.slice(s.indexOf(`<!-- vera-${name} -->`), s.indexOf(`<!-- /vera-${name} -->`));
  assert.equal(part(redrawn, "head"), part(after, "head"));
  assert.equal(part(redrawn, "walk").replace(/\(https:[^)]*files#diff-[^)]*\)/g, "(link)"), part(after, "walk").replace(/\(https:[^)]*files#diff-[^)]*\)/g, "(link)"));
});

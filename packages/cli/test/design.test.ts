import { test } from "node:test";
import assert from "node:assert/strict";
import { fileHunks } from "@vera/agents/triage";
import type { Ask } from "@vera/rules";
import type { LineComment } from "@vera/tools/github";
import { askAgain, attach, DESIGN_MARK, TESTS_LINE, designBody, designEvent, designPlacement, designStates, planDesigns, printOf, shotsOf, staleDesign, withShots, type Design } from "../src/design.ts";
import { designLines } from "../src/signoff.ts";

const patch = ["@@ -1,3 +1,5 @@", " import x", "-<h1>Pricing</h1>", "+<h1>Plans</h1>", "+<p class=\"lead\">", " </main>", "+<footer/>"].join("\n");
const file = "src/pages/pricing.astro";
const hunks = fileHunks([{ path: file, patch }]);
const patches = new Map([[file, patch]]);
const change = { what: "New heading", file, lines: "2-3", page: "/pricing", now: "Plans", was: "Pricing" };
const bot = "vera-agent[bot]";
const asks: Ask[] = [{ who: "@dana", role: "design", action: "ask", why: "" }];

let id = 100;
const line = (o: Partial<LineComment>): LineComment => ({ id: ++id, who: "dana", body: "", path: file, line: 3, replyTo: null, trusted: true, at: "2026-12-01T10:00:00Z", url: `https://x/${id}`, start: null, ...o });

test("a design thread holds its screenshots between markers, swapped in place", () => {
  const body = designBody(change, 1, 2, ["@dana"]);
  assert.match(body, /\*\*Design 1 of 2\*\* · `\/pricing` · for @dana/);
  assert.match(body, /come here once this pull request's preview is ready/);
  assert.equal(shotsOf(body), null);
  const filled = withShots(body, ["| Before | After |", "x"]);
  assert.deepEqual(shotsOf(filled), ["| Before | After |", "x"]);
  assert.ok(filled.endsWith(body.slice(body.indexOf("<sub>"))));
  assert.ok(designBody(change, 1, 2, ["@dana"], undefined, true).includes(TESTS_LINE));
  assert.ok(!body.includes(TESTS_LINE));
  assert.match(staleDesign(filled), /~~Design 1 of 2~~ · `\/pricing` · for @dana · \*\*No longer a design change\*\*/);
  assert.doesNotMatch(staleDesign(filled), /Reply \*\*ok\*\*/);
});

test("a change that isn't on a page of the app says so, with no page and no screenshots to wait for", () => {
  const body = designBody({ what: "Clearer comment wording", page: "" }, 1, 1, ["@dana"]);
  assert.match(body, /^\*\*Design 1 of 1\*\* · for @dana$/m);
  assert.match(body, /isn't on a page of the app, so there are no screenshots/);
  assert.equal(shotsOf(body), null);
  assert.doesNotMatch(designLines({ spots: [], design: "x", docs: [], designs: [{ ...change, page: "", thread: 1, threadUrl: "u" }] }).join("\n"), /``/);
});

test("a change's thread goes on its lines, or on its file's first changed line", () => {
  assert.deepEqual(designPlacement(change, hunks), { line: 3, start: 2 });
  assert.deepEqual(designPlacement({ file, lines: "40" }, hunks), { line: 2 });
  assert.equal(designPlacement({ file: "other.ts", lines: "2" }, hunks), null);
});

test("what a thread's lines say is fingerprinted from the diff, so an edit to them shows", () => {
  const a = printOf(patch, 2, 3);
  assert.equal(a, printOf(patch, 2, 3));
  assert.notEqual(a, printOf(patch.replace("Plans", "Our plans"), 2, 3));
  assert.equal(a, printOf(patch.replace("<footer/>", "<footer></footer>"), 2, 3)); // another line
  assert.equal(printOf(patch, 50, 60), "");
});

test("a new design change gets a thread, then its id once posted", () => {
  const plan = planDesigns([change], [], [], hunks, patches, ["@dana"], "2026-12-01T12:00:00Z");
  assert.equal(plan.start.length, 1);
  assert.deepEqual({ path: plan.start[0]!.path, line: plan.start[0]!.line, start: plan.start[0]!.start }, { path: file, line: 3, start: 2 });
  assert.ok(plan.designs[0]!.print);
  const posted = line({ who: bot, body: plan.start[0]!.body });
  const designs = attach(plan.designs, plan.start, [posted]);
  assert.equal(designs[0]!.thread, posted.id);
  assert.equal(designs[0]!.threadUrl, posted.url);
});

test("a push keeps each change's thread; only one whose lines changed is asked again", () => {
  const root = line({ who: bot, body: withShots(designBody(change, 1, 1, ["@dana"]), ["old shots"]), start: 2, line: 3 });
  const earlier: Design[] = [{ ...change, thread: root.id, threadUrl: root.url, print: printOf(patch, 2, 3) }];
  const now = "2026-12-01T12:00:00Z";
  // Untouched: same thread, same print, its pictures kept, nothing asked.
  const same = planDesigns([{ ...change, keep: 0 }], earlier, [root], hunks, patches, ["@dana"], now);
  assert.deepEqual(same.start, []);
  assert.deepEqual(same.again, []);
  assert.equal(same.designs[0]!.thread, root.id);
  assert.equal(same.designs[0]!.since, undefined);
  assert.deepEqual(same.edits, []);
  // Its lines edited: asked again, from now on.
  const edited = patch.replace("Plans", "Our plans");
  const touched = planDesigns([{ ...change, keep: 0 }], earlier, [root], hunks, new Map([[file, edited]]), ["@dana"], now);
  assert.deepEqual(touched.again, [{ i: 0, thread: root.id }]);
  assert.equal(touched.designs[0]!.since, now);
  // Outdated by GitHub: asked again once, not on every push after.
  const gone = { ...root, line: null };
  const first = planDesigns([{ ...change, keep: 0 }], earlier, [gone], hunks, patches, [], now);
  assert.equal(first.again.length, 1);
  assert.equal(first.designs[0]!.print, "gone");
  const later = planDesigns([{ ...change, keep: 0 }], first.designs, [gone], hunks, patches, [], "2026-12-02T00:00:00Z");
  assert.deepEqual(later.again, []);
  assert.equal(later.designs[0]!.since, now);
  // No longer picked: its thread says so.
  const dropped = planDesigns([], earlier, [root], hunks, patches, [], now);
  assert.equal(dropped.edits.length, 1);
  assert.match(dropped.edits[0]!.body, /No longer a design change/);
  assert.match(dropped.edits[0]!.body, /old shots/);
  // A new change alongside a kept one: the kept thread's label becomes "1 of 2".
  const two = planDesigns([{ ...change, keep: 0 }, { ...change, what: "Footer", lines: "5" }], earlier, [root], hunks, patches, ["@dana"], now);
  assert.equal(two.start.length, 1);
  assert.match(two.edits[0]!.body, /Design 1 of 2/);
  assert.match(two.edits[0]!.body, /old shots/);
  assert.match(askAgain("abcdef123", ["@dana"]), /^@dana: this changed in `abcdef1`/);
});

test("design is signed off once every thread's latest answer from a designer is ok", () => {
  const designs: Design[] = [{ ...change, thread: 1 }, { ...change, thread: 2, since: "2026-12-01T11:00:00Z" }, { ...change }];
  const r = (thread: number, who: string, body: string, at: string, trusted = true) => line({ replyTo: thread, who, body, at, trusted });
  const comments = [
    r(1, "dana", "the spacing is off?", "2026-12-01T10:00:00Z"),
    r(1, "dana", "ok", "2026-12-01T10:30:00Z"),
    r(1, "sam", "looks wrong to me", "2026-12-01T10:40:00Z"), // not asked: doesn't count
    r(2, "dana", "ok", "2026-12-01T10:50:00Z"), // before it was asked again
  ];
  let states = designStates(designs, comments, asks, "author");
  assert.equal(states[0]!.ok?.who, "dana");
  assert.deepEqual(states[1], {});
  assert.deepEqual(states[2], {}); // no thread: doesn't hold the sign-off
  assert.deepEqual(designEvent(designs, states), []);
  states = designStates(designs, [...comments, r(2, "dana", "✓", "2026-12-01T11:30:00Z")], asks, "author");
  assert.deepEqual(designEvent(designs, states), [{ kind: "comment", who: "dana", roles: ["design"], trusted: true, at: "2026-12-01T11:30:00Z" }]);
  // Pushback after an ok holds it again.
  states = designStates(designs, [...comments, r(2, "dana", "✓", "2026-12-01T11:30:00Z"), r(1, "dana", "actually, make it bigger", "2026-12-01T12:00:00Z")], asks, "author");
  assert.equal(states[0]!.change, "dana");
  assert.deepEqual(designEvent(designs, states), []);
  // A team asked: anyone who can write to the repo, except the author.
  const team: Ask[] = [{ who: "@org/design", role: "design", action: "ask", why: "" }];
  assert.equal(designStates([designs[0]!], [r(1, "lee", "ok", "2026-12-01T10:00:00Z")], team, "author")[0]!.ok?.who, "lee");
  assert.deepEqual(designStates([designs[0]!], [r(1, "author", "ok", "2026-12-01T10:00:00Z")], team, "author")[0], {});
  assert.deepEqual(designStates([designs[0]!], [r(1, "lee", "ok", "2026-12-01T10:00:00Z", false)], team, "author")[0], {});
});

test("the designer's block links each design thread with where it stands", () => {
  const brief = { spots: [], design: "A new pricing heading", docs: [], designs: [{ ...change, thread: 1, threadUrl: "https://x/1" }, { ...change, what: "Footer" }] };
  const text = designLines(brief, [{ ok: { who: "dana", at: "", trusted: true } }, {}]).join("\n");
  assert.match(text, /reply \*\*ok\*\* in each/);
  assert.match(text, /- \[New heading\]\(https:\/\/x\/1\) · `\/pricing` \*\*ok by @dana\*\*/);
  assert.doesNotMatch(text, /Footer/); // no thread
  assert.match(designLines({ ...brief, designs: [] }).join("\n"), /adds before-and-after screenshots to its comment/);
  assert.ok(DESIGN_MARK.startsWith("<!--"));
});

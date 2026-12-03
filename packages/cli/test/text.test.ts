import { test } from "node:test";
import assert from "node:assert/strict";
import { lineLabel, mdCell, mdText, sentence, slackText, startLine } from "../src/text.ts";
import { replaceSection, section, sectionOf, withSection } from "../src/comments.ts";
import { threadBody } from "../src/threads.ts";
import { designBody, shotsOf, withShots } from "../src/design.ts";
import type { Spot } from "../src/people.ts";

test("model text can't open HTML or leave its line, but code spans show as written", () => {
  assert.equal(mdText("a <details> b\n  `x < y` c"), "a &lt;details> b `x < y` c");
  assert.equal(mdText("see `<!-- /vera-walk -->`"), "see `&lt;!-- /vera-walk -->`", "a marker in a code span can't pass for Vera's");
  assert.equal(mdCell("a | b `c | d`"), "a \\| b `c \\| d`", "a pipe ends a cell, even in a code span");
  assert.equal(slackText(" <@U1> & <http://x|y>\n"), "&lt;@U1&gt; &amp; &lt;http://x|y&gt;");
  assert.equal(sentence("  Totals can go negative "), "Totals can go negative.");
  assert.equal(sentence("Is it?"), "Is it?");
});

test("line labels and the first line of a range", () => {
  assert.equal(lineLabel("12-20"), "L12-20");
  assert.equal(lineLabel("L12-20"), "L12-20");
  assert.equal(startLine("L10–12, L40"), 10);
  assert.equal(startLine("none"), 0);
});

test("a spot's and a design change's thread keep code spans as written, and escape the rest", () => {
  const spot: Spot = { file: "a.ts", label: "a.ts", lines: "1-3", url: null, what: "Compares `a < b`", why: "A <script> could run", risk: "high", who: ["@ana"] };
  const body = threadBody(spot, 1, 1);
  assert.match(body, /Compares `a < b`\. A &lt;script> could run\./);
  assert.match(body, /\*\*Verify 1 of 1\*\* · High risk · for @ana/);
  const design = designBody({ what: "The `<Coupon>` field\nmoved", page: "/cart" }, 1, 1, ["@lena"]);
  assert.match(design, /The `<Coupon>` field moved\./);
});

test("sections between markers: read, swapped, and left alone when missing", () => {
  const body = ["top", ...section("status", ["old"]), "bottom"].join("\n");
  assert.deepEqual(sectionOf(body, "status"), ["old"]);
  assert.equal(withSection(body, "status", ["new", "lines"]), ["top", ...section("status", ["new", "lines"]), "bottom"].join("\n"));
  assert.equal(replaceSection("no markers", "status", "x"), null);
  assert.equal(withSection("no markers", "status", ["x"]), "no markers");
  // A design thread's screenshots are a section too.
  const thread = designBody({ what: "x", page: "/" }, 1, 1, []);
  assert.equal(shotsOf(thread), null, "the waiting line isn't a screenshot");
  assert.deepEqual(shotsOf(withShots(thread, ["| Before | After |", "x"])), ["| Before | After |", "x"]);
  assert.equal(withShots("no markers", ["x"]), "no markers");
});

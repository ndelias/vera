import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { guideRequest, parseGuideParts } from "../src/guide.ts";
import { GUIDE, parseGuide } from "../src/evals/retired.ts";

const reply = (text: string, stop: Anthropic.Message["stop_reason"] = "end_turn") =>
  ({ stop_reason: stop, content: [{ type: "text", text }] }) as unknown as Anthropic.Message;

test("the Guide reads the same numbered hunks as Triage", () => {
  const r = guideRequest("m", "Coupons", [{ id: 0, path: "a.ts", text: "@@ -1 +1 @@\n-x\n+y" }]);
  assert.match(String(r.messages[0]!.content), /=== a\.ts\n\[h0\]/);
});

test("every hunk ends up in exactly one step, and nothing is left unlisted", () => {
  const steps = parseGuide(reply(JSON.stringify({ steps: [
    { title: "Applies the coupon", explain: "Discount at checkout.", hunks: [0, 2, 9] },
    { title: "Tests it", explain: "Covers two coupons.", hunks: [2, 3] },
    { title: "Nothing real", explain: "", hunks: [42] },
  ] })), [0, 1, 2, 3]);
  assert.deepEqual(steps?.map((s) => [s.title, s.hunks]), [["Applies the coupon", [0, 2]], ["Tests it", [3]], ["Other changes", [1]]]);
});

test("an unusable answer gives no walkthrough", () => {
  assert.equal(parseGuide(reply("{", "max_tokens"), [0]), null);
  assert.equal(parseGuide(reply(JSON.stringify({ steps: [] })), [0]), null);
  assert.equal(parseGuide(reply("not json"), [0]), null);
});

test("v4 is the product's Guide: plain words, the why, and tests only by what they assert", () => {
  const sys = (r: ReturnType<typeof guideRequest>) => (r.system as { text: string }[])[0]!.text;
  const v4 = sys(guideRequest("m", "t", [{ id: 0, path: "a", text: "@@ -1 +1 @@" }]));
  assert.match(v4, /Say why\./);
  assert.match(v4, /a 401 \(not signed in\)/);
  assert.match(v4, /Describe only assertions you can see in the diff/);
  assert.match(v4, /Never sum up the rest with "only"/);
  assert.match(v4, /Quote exact values and rules/);
  assert.ok(!v4.includes("say what they prove"), "v3's test rule is replaced, not repeated");
  assert.ok(!sys(guideRequest("m", "t", [], [], GUIDE.v3)).includes("Describe only assertions"), "v3 stays as it was checked");
  assert.ok(!sys(guideRequest("m", "t", [], [], GUIDE.v2)).includes("Say why."), "v2 stays as it was rated");
});

test("asked again for what it left out, the Guide sees the steps it already wrote", () => {
  const r = guideRequest("m", "Coupons", [{ id: 4, path: "b.ts", text: "@@ -1 +1 @@" }], ["Applies the coupon", "Tests it"]);
  assert.match(String(r.messages[0]!.content), /^The walkthrough already has these steps: 1\. Applies the coupon; 2\. Tests it\. Group and explain only the hunks below/);
  assert.match(String(r.messages[0]!.content), /\[h4\]/);
});

test("the parts it left out come back separately, for a second pass", () => {
  const parts = parseGuideParts(reply(JSON.stringify({ steps: [{ title: "Applies the coupon", explain: "x", hunks: [0] }] })), [0, 1, 2]);
  assert.deepEqual(parts?.left, [1, 2]);
  assert.deepEqual(parts?.steps.map((s) => s.title), ["Applies the coupon"]);
});

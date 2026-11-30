import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { lookRequest, parseLook } from "../src/investigate.ts";

const reply = (text: string, stop: Anthropic.Message["stop_reason"] = "end_turn") =>
  ({ content: [{ type: "text", text }], stop_reason: stop }) as unknown as Anthropic.Message;

test("the look sees who asked what, where, and the whole change", () => {
  const r = lookRequest("m", { title: "Coupons", about: null, file: "test/coupons.test.js", lines: "1-18", by: "@mira", concern: "does this cover an expired coupon",
    diff: "@@ -0,0 +1 @@\n+test('expired')", others: [{ path: "src/coupons.js", patch: "+if (today > expires) return null" }] });
  const content = String(r.messages[0]!.content);
  assert.match(content, /@mira asked for a closer look at test\/coupons\.test\.js lines 1-18: does this cover an expired coupon/);
  assert.match(content, /--- src\/coupons\.js\n\+if \(today > expires\) return null/);
  assert.match((r.system as { text: string }[])[0]!.text, /Never say the change is approved/);
});

test("a finding keeps only places in the change, at most three, and a real risk", () => {
  const files = ["src/coupons.js", "test/coupons.test.js"];
  const f = parseLook(reply(JSON.stringify({ answer: " Partly. ", risk: "high", places: [
    { file: "src/coupons.js", lines: "L12" }, { file: "elsewhere.js", lines: "4" }, { file: "test/coupons.test.js", lines: "15–18" }, { file: "src/coupons.js", lines: "1" }, { file: "src/coupons.js", lines: "2" }] })), files);
  assert.deepEqual(f, { answer: "Partly.", risk: "high", places: [{ file: "src/coupons.js", lines: "12" }, { file: "test/coupons.test.js", lines: "15-18" }, { file: "src/coupons.js", lines: "1" }] });
  assert.equal(parseLook(reply(JSON.stringify({ answer: "x", risk: "severe", places: [] })), files), null);
  assert.equal(parseLook(reply("nope"), files), null);
  assert.equal(parseLook(reply("{}", "max_tokens"), files), null);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { parseRecheck, recheckRequest } from "../src/recheck.ts";

const reply = (text: string, stop: Anthropic.Message["stop_reason"] = "end_turn") =>
  ({ content: [{ type: "text", text }], stop_reason: stop }) as unknown as Anthropic.Message;

test("the re-check sees the spot, who wants to skip it and why, and the whole change", () => {
  const r = recheckRequest("m", {
    title: "Coupons", about: null, by: "@ana", reason: "just a config rename",
    spot: { file: "config.ts", lines: "4-6", what: "Renames the refund key", why: "The refund job reads it" },
    diff: "@@ -4 +4 @@\n-refundKey\n+refund_key", others: [{ path: "jobs/refund.ts", patch: "+read('refundKey')" }],
  });
  const content = String(r.messages[0]!.content);
  assert.match(content, /The spot you flagged: config\.ts lines 4-6\. Renames the refund key\. Why you flagged it: The refund job reads it/);
  assert.match(content, /@ana says it doesn't need them: just a config rename/);
  assert.match(content, /--- jobs\/refund\.ts\n\+read\('refundKey'\)/);
  assert.match((r.system as { text: string }[])[0]!.text, /If you're unsure, agree/);
});

test("it agrees, or says what's still risky; anything else is no answer", () => {
  assert.deepEqual(parseRecheck(reply(JSON.stringify({ agree: true, note: "" }))), { agree: true, note: "" });
  assert.deepEqual(parseRecheck(reply(JSON.stringify({ agree: false, note: " The refund job still reads refundKey (jobs/refund.ts). " }))), { agree: false, note: "The refund job still reads refundKey (jobs/refund.ts)." });
  assert.equal(parseRecheck(reply("not json")), null);
  assert.equal(parseRecheck(reply(JSON.stringify({ note: "x" }))), null);
  assert.equal(parseRecheck(reply("{}", "max_tokens")), null);
});

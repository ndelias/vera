import { test } from "node:test";
import assert from "node:assert/strict";
import type { Ask } from "@vera/rules";
import type { LineComment } from "@vera/tools/github";
import type { Brief, Spot } from "../src/people.ts";
import { designLinks, signedOff, updateSlack } from "../src/flow.ts";

const asks: Ask[] = [
  { who: "@ana", role: "engineer", action: "ask", why: "owns Checkout" },
  { who: "@lena", role: "design", action: "ask", why: "the coupon field" },
];
const spot = (thread: number, extra: Partial<Spot> = {}): Spot =>
  ({ file: "a.ts", label: "a.ts", lines: `${thread}-${thread + 2}`, url: null, what: "Applies the discount", why: "Totals can go negative", risk: "high", who: ["@ana"], thread, threadUrl: `https://github.com/o/r/pull/7#discussion_r${thread}`, ...extra });
let n = 0;
const reply = (who: string, body: string, replyTo: number): LineComment =>
  ({ id: ++n + 100, who, body, path: "a.ts", line: 10, replyTo, trusted: true, at: `2026-12-03T1${n % 10}:00:00Z`, url: `u${n}` });
const ref = { owner: "o", repo: "r", number: 7, url: "https://github.com/o/r/pull/7" };

test("ok on all of someone's spots signs them off; a cleared spot counts as done", () => {
  const spots = [spot(40), spot(41)];
  const base = { asks, author: "bo", reviews: [], comments: [], app: undefined, sent: {}, spots };
  assert.equal(signedOff({ ...base, lines: [reply("ana", "ok", 40)] }).s.roles[0]!.by, undefined, "one of two isn't enough");
  assert.equal(signedOff({ ...base, lines: [reply("ana", "ok", 40), reply("ana", "✓", 41)] }).s.roles[0]!.by, "@ana");
  const cleared = [spot(40), spot(41, { cleared: { by: "@ana", reason: "generated", over: false, at: "2026-12-03T12:00:00Z" } })];
  assert.equal(signedOff({ ...base, spots: cleared, lines: [reply("ana", "ok", 40)] }).s.roles[0]!.by, "@ana");
  assert.equal(signedOff({ ...base, lines: null }).answered, null, "threads that couldn't be read count nothing");
});

test("ok in every design thread signs off design", () => {
  const designs = [{ what: "The coupon field", file: "a.tsx", lines: "3-9", page: "/cart", now: "a field", was: "nothing", thread: 50, threadUrl: "https://github.com/o/r/pull/7#discussion_r50" }];
  const r = signedOff({ asks, author: "bo", reviews: [], comments: [], app: undefined, sent: {}, designs, states: [{ ok: { who: "lena", at: "2026-12-03T12:00:00Z", trusted: true } }] });
  assert.equal(r.s.roles.find((x) => x.role === "design")!.by, "@lena");
  assert.deepEqual(designLinks(designs, [{ ok: { who: "lena", at: "", trusted: true } }]).designs?.[0]?.state, { ok: true, text: "ok by @lena" });
  assert.deepEqual(designLinks([{ what: "x", file: "a.tsx", lines: "1", page: "", now: "", was: "" }], []), {}, "no thread, nothing to link");
});

test("Slack updates carry what the comment shows: the spots' answers, from the threads", async () => {
  const brief: Brief = { spots: [spot(40), spot(41, { cleared: { by: "@ana", reason: "generated", over: false, at: "" } })], design: null, docs: [], verify: true, summary: "Adds coupons." };
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl = (async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return { json: async () => ({ ok: true, channel: "D1", ts: "100.2" }) };
  }) as unknown as typeof fetch;
  const real = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try {
    const s = signedOff({ asks, author: "bo", reviews: [], comments: [], app: "vera-slack", sent: {}, spots: brief.spots, lines: [reply("ana", "ok", 40)] }).s;
    const out = await updateSlack({ token: "xoxb-test", ids: new Map(), ref, title: "Coupons", author: "bo", asks, brief, exam: null, s,
      lines: [reply("ana", "ok", 40)], app: "vera-slack", sent: { "@ana": { channel: "D1", ts: "100.1" } } });
    assert.deepEqual(out.problems, []);
    assert.equal(out.everyone.length, 2);
    const blocks = JSON.stringify(bodies[0]!.blocks);
    assert.match(blocks, /\*✓ verified\*/);
    assert.match(blocks, /\*cleared by @ana\*/);
    assert.match(blocks, /signed off/);
    assert.match(blocks, /Adds coupons\./);
  } finally {
    globalThis.fetch = real;
  }
});

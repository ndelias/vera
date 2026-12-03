import { test } from "node:test";
import assert from "node:assert/strict";
import { signoff, type Ask } from "@vera/rules";
import { people, type Brief } from "../src/people.ts";
import { message, readSent, sendAll, withSent, type Sent } from "../src/slack.ts";
import { sealFor } from "../src/sealed.ts";
import { statusBlock } from "../src/signoff.ts";

const SEAL = sealFor("sk-test", { owner: "o", repo: "r", number: 1 });

const asks: Ask[] = [
  { who: "@ana", role: "engineer", action: "ask", why: "owns Checkout" },
  { who: "@lena", role: "design", action: "ask-lead", why: "might be a design decision (medium)" },
];
const brief: Brief = { spots: [{ file: "src/cart.ts", label: "cart.ts", lines: "10-24", url: "https://x/files#R10", what: "Applies the discount", why: "A negative total is <possible>", risk: "high", who: ["@ana"] }], design: "A coupon field in the cart", docs: [], summary: "Adds coupons.", ai: ["AI help disclosed"] };
const pr = { url: "https://github.com/o/r/pull/7", repo: "o/r", number: 7, title: "Coupons", author: "bo" };
const everyone = people(asks, brief, ["What happens with two coupons?"]);
const text = (m: { blocks: unknown[] }) => JSON.stringify(m.blocks);

test("each person's message is their block: roles, where to look, questions; model text can't make links", () => {
  const ana = message(everyone[0]!, pr, signoff(asks, "bo", []), { summary: "Adds coupons.", ai: ["AI help disclosed"], why: "it's likely AI-written" });
  assert.match(ana.text, /review o\/r#7 \(Engineer\): Coupons/);
  const t = text(ana);
  assert.match(t, /○ \*Engineer\* · waiting · owns Checkout/);
  assert.match(t, /\*High\* · <https:\/\/x\/files#R10\|`cart.ts` L10-24> · Applies the discount\./);
  assert.match(t, /A negative total is &lt;possible&gt;\./);
  assert.match(t, /1\. What happens with two coupons\?/);
  assert.ok(!t.includes("The design"));
  const lena = text(message(everyone[1]!, pr, signoff(asks, "bo", []), {}));
  assert.match(lena, /\*Design\* \(as lead\)/);
  assert.match(lena, /\*The design:\* A coupon field in the cart\./);
  assert.ok(!lena.includes("cart.ts") && !lena.includes("Before you sign off"));
});

test("once the engineer has signed off, the questions go and the result shows", () => {
  const s = signoff(asks, "bo", [{ kind: "review", who: "ana", state: "APPROVED", trusted: true }]);
  const t = text(message(everyone[0]!, pr, s, {}, { questions: 1, answered: 1, passed: 1, graded: true, reasons: [] }));
  assert.match(t, /✓ \*Engineer\* · signed off · understood 1 of 1/);
  assert.ok(!t.includes("Before you sign off"));
});

test("with the GitHub App set up, the message has a Sign off button until their roles are signed off", () => {
  const button = (m: { blocks: unknown[] }) => (m.blocks as { type: string; elements?: { action_id: string; value: string }[] }[]).find((b) => b.type === "actions")?.elements?.[0];
  const waiting = message(everyone[0]!, pr, signoff(asks, "bo", []), { signOff: true });
  assert.deepEqual([button(waiting)?.action_id, button(waiting)?.value], ["vera_sign_off", pr.url]);
  assert.match(text(waiting), /press Sign off below/);
  assert.equal(button(message(everyone[0]!, pr, signoff(asks, "bo", []), {})), undefined, "no app, no button");
  assert.match(text(message(everyone[0]!, pr, signoff(asks, "bo", []), {})), /Answer on the pull request/);
  const done = signoff(asks, "bo", [{ kind: "review", who: "ana", state: "APPROVED", trusted: true }]);
  assert.equal(button(message(everyone[0]!, pr, done, { signOff: true })), undefined);
});

function fakeSlack(replies: Record<string, object[]>) {
  const calls: { method: string; body: Record<string, unknown> }[] = [];
  const f = (async (url: string, init: { body: string }) => {
    const method = url.split("/").pop()!;
    calls.push({ method, body: JSON.parse(init.body) });
    return { json: async () => replies[method]!.shift() ?? { ok: true } };
  }) as unknown as typeof fetch;
  return { f, calls };
}

test("people with a Slack ID are messaged once, then their message is updated; the rest are skipped", async () => {
  const ids = new Map([["@ana", "U0ANA0001"]]);
  const render = (p: (typeof everyone)[number]) => message(p, pr, signoff(asks, "bo", []), {});
  const first = fakeSlack({ "chat.postMessage": [{ ok: true, channel: "D1", ts: "1.1" }] });
  const one = await sendAll("xoxb-test", ids, everyone, render, {}, first.f);
  assert.deepEqual(one.sent, { "@ana": { channel: "D1", ts: "1.1" } });
  assert.deepEqual(first.calls.map((c) => [c.method, c.body.channel]), [["chat.postMessage", "U0ANA0001"]]);
  assert.equal(first.calls[0]!.body.unfurl_links, false, "no GitHub preview cards");
  const again = fakeSlack({ "chat.update": [{ ok: true }] });
  const two = await sendAll("xoxb-test", ids, everyone, render, one.sent, again.f);
  assert.deepEqual(two.sent, one.sent);
  assert.deepEqual(again.calls.map((c) => [c.method, c.body.ts]), [["chat.update", "1.1"]]);
  assert.deepEqual(again.calls[0]!.body.attachments, [], "an update clears old preview cards");
});

test("someone no longer asked is told so; a deleted message is sent again; failures are reported, not thrown", async () => {
  const prior: Sent = { "@ana": { channel: "D1", ts: "1.1" }, "@old": { channel: "D9", ts: "9.9" } };
  const render = (p: (typeof everyone)[number]) => message(p, pr, signoff(asks, "bo", []), {});
  const slack = fakeSlack({ "chat.update": [{ ok: false, error: "message_not_found" }, { ok: true }], "chat.postMessage": [{ ok: true, channel: "D1", ts: "2.2" }] });
  const r = await sendAll("xoxb-test", new Map([["@ana", "U0ANA0001"]]), everyone, render, prior, slack.f);
  assert.deepEqual(r.sent, { "@ana": { channel: "D1", ts: "2.2" } });
  assert.match(JSON.stringify(slack.calls.at(-1)!.body), /no longer asked/);
  const broken = fakeSlack({ "chat.postMessage": [{ ok: false, error: "invalid_auth" }] });
  const b = await sendAll("xoxb-bad", new Map([["@ana", "U0ANA0001"]]), everyone, render, {}, broken.f);
  assert.deepEqual(b, { sent: {}, problems: ["@ana: invalid_auth"] });
});

test("which message is whose rides in Vera's comment", () => {
  const sent: Sent = { "@ana": { channel: "D1", ts: "1.1" } };
  const body = withSent("<!-- vera-review -->\nthe rest", sent, SEAL);
  assert.deepEqual(readSent(body, SEAL), sent);
  assert.equal(withSent(body, { "@ana": { channel: "D1", ts: "2.2" } }, SEAL).match(/vera-slack/g)?.length, 1);
  assert.equal(withSent(body, {}, SEAL), "<!-- vera-review -->\nthe rest");
  assert.equal(withSent("<!-- vera-review -->\n\n\nx", {}, SEAL), "<!-- vera-review -->\n\n\nx");
});

test("with Verify, each of your spots has Verified, Explain this, Needs a change and Not needed, until you've verified it", () => {
  const vbrief: Brief = { ...brief, verify: true, spots: brief.spots.map((s, i) => ({ ...s, thread: 40 + i, threadUrl: `${pr.url}#discussion_r${40 + i}` })) };
  const ana = people(asks, vbrief, [])[0]!;
  const status = vbrief.spots.map(() => ({ verified: [] as string[], change: [] as string[], asked: false }));
  let m = text(message(ana, pr, signoff(asks, "bo", []), { signOff: true, verify: { spots: vbrief.spots, status } }));
  assert.match(m, /\*Verify these spots\*/);
  assert.match(m, /\*Verify 1 of \d+\* · High · <https:\/\/github\.com\/o\/r\/pull\/7#discussion_r40\|/);
  for (const id of ["vera_spot_verified", "vera_spot_explain", "vera_spot_change", "vera_spot_skip"]) assert.ok(m.includes(id), id);
  assert.ok(m.includes(JSON.stringify(JSON.stringify({ url: pr.url, spot: 0 })).slice(1, -1)), "the button names the pull request and the spot");

  status[0]!.verified.push("ana");
  m = text(message(ana, pr, signoff(asks, "bo", []), { signOff: true, verify: { spots: vbrief.spots, status } }));
  assert.match(m, /\*Verify 1 of \d+\*[^"]*\*✓ verified\*/);

  const noApp = text(message(ana, pr, signoff(asks, "bo", []), { verify: { spots: vbrief.spots, status } }));
  assert.ok(!noApp.includes("vera_spot_verified"), "no app, no buttons: answer in the thread");
  assert.match(noApp, /Answer each spot in its thread/);
});

test("the Slack message points to the walkthrough, with its steps counted", () => {
  const m = text(message(everyone[0]!, pr, signoff(asks, "bo", []), { walk: { steps: 4, verify: 1, skim: 2, cleared: 1 } }));
  assert.match(m, /\*The whole change in 4 steps\* \(1 to verify, 2 to skim, 1 cleared\): the walkthrough is in <https:\/\/github\.com\/o\/r\/pull\/7\|Vera's comment on the pull request>\./);
});

test("Slack says what the comment says about each spot and role: cleared, added, a question, the author", () => {
  const spots: Brief["spots"] = [
    { ...brief.spots[0]!, thread: 40, threadUrl: `${pr.url}#discussion_r40`, cleared: { by: "@ana", reason: "generated code", over: false, at: "2026-12-03T10:00:00Z" } },
    { ...brief.spots[0]!, lines: "30-31", thread: 41, threadUrl: `${pr.url}#discussion_r41`, added: { by: "@lena", reason: "the rounding", at: "2026-12-03T10:00:00Z" } },
  ];
  const vbrief: Brief = { ...brief, verify: true, spots };
  const ana = people(asks, vbrief, [])[0]!;
  const status = [{ verified: [], change: [], asked: false }, { verified: [], change: [], asked: true }];
  const s = signoff(asks, "ana", [{ kind: "comment", who: "ana", roles: ["engineer"], trusted: true }]);
  const m = text(message(ana, pr, s, { signOff: true, verify: { spots, status } }));
  const comment = statusBlock(s, asks, SEAL, undefined, {}, { brief: vbrief, exam: null, status });
  // The same words in both.
  for (const said of ["cleared by @ana", "added by @lena", "a question in the thread", "(author)"]) {
    assert.ok(comment.includes(said), `comment: ${said}`);
    assert.ok(m.includes(said), `Slack: ${said}`);
  }
  assert.ok(!m.includes("✓ verified"), "a cleared spot isn't called verified");
  // Nothing to press on a cleared spot.
  assert.ok(!m.includes(JSON.stringify(JSON.stringify({ url: pr.url, spot: 0 })).slice(1, -1)), "no buttons on a cleared spot");
  assert.ok(m.includes(JSON.stringify(JSON.stringify({ url: pr.url, spot: 1 })).slice(1, -1)), "buttons on the open one");
});

test("Slack says where each design thread stands, as the comment does", () => {
  const lena = people(asks, brief, [])[1]!;
  const m = text(message(lena, pr, signoff(asks, "bo", []), { designs: [
    { what: "The coupon field", url: `${pr.url}#discussion_r50`, page: "/cart", state: { ok: true, text: "ok by @lena" } },
    { what: "The total", url: `${pr.url}#discussion_r51`, page: "/cart", state: { ok: false, text: "to look at" } },
  ] }));
  assert.match(m, /✓ <[^>]+\|The coupon field> · `\/cart` · \*ok by @lena\*/);
  assert.match(m, /○ <[^>]+\|The total> · `\/cart` · \*to look at\*/);
});

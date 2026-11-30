// The demo's scripted run: one fictional pull request at a fictional shop
// (Larkspur), written as a trace in the format Vera's runs write
// (@vera/core's TraceEvent), and replayed by the viewer. The agents and steps
// are the ones Vera runs (v0.9): the Briefer picks the spots to verify,
// Triage clears what's safe to skip, the Guide writes the walkthrough, the
// Explainer answers questions in a spot's thread, and plain code decides who
// signs off. The words, tokens and timings are written for the demo; costs
// come from the real price table.
// Copy is a draft in Nahuel's voice, for him to edit.

import { costUsd } from "@vera/core/pricing";
import type { AgentName, ChangeRef, TraceEvent } from "@vera/core/trace";

export const MODEL = "claude-sonnet-5-5";

export type Risk = "high" | "mid" | "low";
export type Level = "verify" | "skim" | "cleared";

export type ChangedFile = { path: string; added: number; removed: number };

export const CHANGE: ChangeRef & { author: string; files: ChangedFile[] } = {
  host: "github",
  repo: "larkspur/shop",
  number: 482,
  url: "#",
  title: "Move checkout totals to the new pricing service",
  author: "@mira",
  files: [
    { path: "src/pricing/client.ts", added: 76, removed: 0 },
    { path: "src/checkout/totals.ts", added: 120, removed: 64 },
    { path: "src/checkout/rounding.ts", added: 48, removed: 0 },
    { path: "src/api/customer.ts", added: 18, removed: 4 },
    { path: "src/ui/OrderSummary.tsx", added: 38, removed: 12 },
    { path: "src/ui/OrderSummary.css", added: 14, removed: 6 },
    { path: "tests/checkout/totals.test.ts", added: 62, removed: 2 },
    { path: "package-lock.json", added: 40, removed: 12 },
  ],
};
export const ADDED = CHANGE.files.reduce((n, f) => n + f.added, 0);
export const REMOVED = CHANGE.files.reduce((n, f) => n + f.removed, 0);
export const CHANGED = ADDED + REMOVED;

/** What it can ask, and what Vera answers from the whole change. */
export type Ask = { id: string; question: string; tool: { name: string; summary: string }; answer: string; refs: string[] };

export type Spot = {
  id: string;
  risk: Risk;
  file: string;
  lines: string;
  /** How many changed lines the spot covers. */
  size: number;
  what: string;
  why: string;
  diff: string[];
  asks: Ask[];
  /** A change the reviewer can suggest, and the author's reply once it's in. */
  suggest?: { text: string; code: string[]; reply: string };
};

export const SPOTS: Spot[] = [
  {
    id: "timeout",
    risk: "high",
    file: "src/pricing/client.ts",
    lines: "9-17",
    size: 9,
    what: "Calls the pricing service, with an 800 ms timeout",
    why: "If it's slow, checkout falls back to the old in-house prices. Check that's what a customer should see.",
    diff: [
      "+export async function quote(cart: Cart): Promise<Totals> {",
      "+  const res = await withTimeout(pricing.quote(cart), 800).catch(() => null);",
      "+  if (!res) return legacyTotals(cart); // fall back to in-house prices",
      "+  return res.totals;",
      "+}",
    ],
    asks: [
      {
        id: "down",
        question: "What does the customer see if the service is down?",
        tool: { name: "code.read", summary: "pricing/client.ts quote(), ui/OrderSummary.tsx" },
        answer:
          "The in-house totals, as before this change. quote() gives up after 800 ms and returns legacyTotals(cart), so there's no error. The 'Prices updated' line in OrderSummary.tsx only shows when the service answered with a different total, so it doesn't show either.",
        refs: ["src/pricing/client.ts:12-16", "src/ui/OrderSummary.tsx:41"],
      },
    ],
  },
  {
    id: "rounding",
    risk: "high",
    file: "src/checkout/rounding.ts",
    lines: "12-24",
    size: 13,
    what: "Percentage codes now round each item",
    why: "Orders with several items can change by a cent or two.",
    diff: [
      "-  return round2(subtotal * (1 - pct)); // round the order total",
      "+  return sum(items.map((i) => round2(i.price * i.qty * (1 - pct)))); // round each line",
    ],
    asks: [
      {
        id: "which",
        question: "Which orders change, and by how much?",
        tool: { name: "code.search", summary: "SPRING15|WELCOME10|VIP20 → config/discounts.ts" },
        answer:
          "Only orders with a percentage code and two or more items. Each item now rounds on its own, so a total can move by a cent per item. With SPRING15, an $8.49 item and a $6.75 item came to $12.95 and now come to $12.96. Fixed-amount codes don't go through this function.",
        refs: ["src/checkout/rounding.ts:12-18", "config/discounts.ts"],
      },
    ],
  },
  {
    id: "tests",
    risk: "mid",
    file: "tests/checkout/totals.test.ts",
    lines: "1-60",
    size: 60,
    what: "Tests for the new totals",
    why: "They cover the service call and the fallback, but not the new per-item rounding.",
    diff: [
      "+test('uses the service quote', async () => { … })",
      "+test('falls back to in-house totals after 800 ms', async () => { … })",
    ],
    asks: [
      {
        id: "gap",
        question: "Which cases aren't tested?",
        tool: { name: "code.read", summary: "tests/checkout/totals.test.ts, checkout/rounding.ts" },
        answer:
          "Both new branches in rounding.ts: an order with several items under a percentage code, and a line with zero quantity. The two tests check the quote from the service and the fallback after 800 ms, nothing about rounding.",
        refs: ["tests/checkout/totals.test.ts:1-60", "src/checkout/rounding.ts:12-24"],
      },
    ],
    suggest: {
      text: "Add a test for a two-item order with SPRING15:",
      code: ["test('SPRING15 rounds each item', () => {", "  expect(total([8.49, 6.75], 'SPRING15')).toBe(12.96);", "});"],
      reply: "Good catch, added it in 3f2c1a.",
    },
  },
];

export const SPOT_LINES = SPOTS.reduce((n, s) => n + s.size, 0);

export type Step = { title: string; level: Level; files: string[]; explain: string; reason?: string };

export const WALK: Step[] = [
  {
    title: "Asks the pricing service for totals, with a fallback",
    level: "verify",
    files: ["src/pricing/client.ts", "src/checkout/totals.ts"],
    explain:
      "To move pricing out of checkout, totals.ts now asks the pricing service for a quote. If it doesn't answer within 800 ms, checkout uses the old in-house prices, so a customer never sees an error.",
  },
  {
    title: "Rounds percentage discounts per item",
    level: "verify",
    files: ["src/checkout/rounding.ts"],
    explain: "Percentage codes now round each line instead of the order total once. Orders with several items can move by a cent. Fixed-amount codes don't go through this path.",
  },
  {
    title: "Sends the customer's tier with each quote",
    level: "skim",
    files: ["src/api/customer.ts"],
    explain: "The quote request carries the cart, the currency and the customer's tier. No customer ID, email or address.",
  },
  {
    title: "Shows a 'Prices updated' line in the order summary",
    level: "skim",
    files: ["src/ui/OrderSummary.tsx", "src/ui/OrderSummary.css"],
    explain: "When the service's total differs from the in-house one, the summary adds a muted 'Prices updated' line. Nothing changes on mobile.",
  },
  {
    title: "Tests the service call and the fallback",
    level: "verify",
    files: ["tests/checkout/totals.test.ts"],
    explain: "Tests check that a quote from the service is used, and that a timeout falls back to the in-house totals.",
  },
  { title: "Updates the lockfile", level: "cleared", files: ["package-lock.json"], explain: "The pricing client's package and what it pulls in.", reason: "lockfile" },
];

export const CLEARED_LINES = CHANGE.files.filter((f) => WALK.some((s) => s.level === "cleared" && s.files.includes(f.path))).reduce((n, f) => n + f.added + f.removed, 0);
export const ABOUT =
  "Moves checkout totals to a new pricing service, with the old prices as a fallback when it's slow. Percentage codes now round per item, and the order summary says when prices changed.";
export const DESIGN_CALL = "A 'Prices updated' line in the order summary, shown when the service changes a total.";

const call = (agent: AgentName, at: number, input: number, cacheRead: number, output: number, latencyMs: number): TraceEvent => ({
  type: "model.call",
  at,
  agent,
  model: MODEL,
  inputTokens: input,
  outputTokens: output,
  cacheReadTokens: cacheRead,
  cacheWriteTokens: 0,
  costUsd: costUsd(MODEL, { inputTokens: input, outputTokens: output, cacheReadTokens: cacheRead }),
  latencyMs,
  stopReason: "end_turn",
});

const tool = (agent: AgentName, at: number, name: string, summary: string, latencyMs: number): TraceEvent => ({
  type: "tool.call",
  at,
  agent,
  tool: name,
  input: { repo: CHANGE.repo, pr: CHANGE.number },
  summary,
  ok: true,
  latencyMs,
});

/** Where a spot's thread lives in the trace. */
export const threadOf = (spot: string) => `spot:${spot}`;

/** Everything up to the reviewer's turn: the three agents, then who's asked. */
export const BEFORE_REVIEW: TraceEvent[] = [
  { type: "run.start", at: 0, runId: "demo-482", change: CHANGE, models: { briefer: MODEL, triage: MODEL, guide: MODEL, explainer: MODEL } },
  { type: "agent.start", at: 300, agent: "briefer", task: "Pick the spots that need a person" },
  tool("briefer", 700, "github.get_pull_request", `#482 · ${CHANGE.files.length} files · +${ADDED} −${REMOVED}`, 320),
  tool("briefer", 1300, "github.get_diff", `${CHANGED} changed lines in ${CHANGE.files.length} files`, 540),
  tool("briefer", 2000, "vera_yml.read", "checkout → @you · ui → @ines (design)", 90),
  call("briefer", 2600, 18_400, 2_000, 900, 4_200),
  { type: "agent.output", at: 6_900, agent: "briefer", output: { spots: SPOTS.map((s) => s.id) } },
  { type: "agent.end", at: 7_000, agent: "briefer", latencyMs: 6_700 },
  tool("briefer", 7_300, "github.start_threads", `${SPOTS.length} threads on the code, for @you`, 410),
  { type: "agent.start", at: 7_900, agent: "triage", task: "Clear what's safe to skip, with a reason" },
  call("triage", 8_200, 16_800, 2_000, 520, 3_100),
  { type: "agent.output", at: 11_400, agent: "triage", output: { cleared: [{ file: "package-lock.json", reason: "lockfile" }] } },
  { type: "agent.end", at: 11_500, agent: "triage", latencyMs: 3_600 },
  { type: "agent.start", at: 11_900, agent: "guide", task: "Walk through every change, in reading order" },
  call("guide", 12_200, 17_200, 2_000, 1_400, 5_400),
  { type: "agent.output", at: 17_700, agent: "guide", output: { steps: WALK.length } },
  { type: "agent.end", at: 17_800, agent: "guide", latencyMs: 5_900 },
  { type: "rule.eval", at: 18_200, rule: "checkout → engineer", matched: true, detail: "@you owns src/checkout/ and src/pricing/" },
  { type: "rule.eval", at: 18_600, rule: "design decision → designer", matched: true, detail: "@ines: the 'Prices updated' line" },
  { type: "signoff", at: 19_000, role: "Engineer", who: "@you", via: "github", status: "asked" },
  { type: "signoff", at: 19_000, role: "Design", who: "@ines", via: "slack", status: "asked" },
  tool("signoff", 19_300, "slack.post", "@ines · the design call and the walkthrough", 240),
];

/** The reviewer asks Vera in a spot's thread; the Explainer answers from the whole change. */
export function askEvents(start: number, spot: Spot, ask: Ask): TraceEvent[] {
  const channel = threadOf(spot.id);
  return [
    { type: "chat", at: start, via: "github", channel, who: "@you", text: ask.question },
    { type: "agent.start", at: start + 200, agent: "explainer", task: `Answer @you in the thread on ${spot.file}` },
    tool("explainer", start + 500, ask.tool.name, ask.tool.summary, 280),
    call("explainer", start + 900, 9_600, 2_000, 210, 1_800),
    { type: "chat", at: start + 2_800, via: "github", channel, who: "@vera", text: ask.answer, refs: ask.refs },
    { type: "agent.end", at: start + 2_900, agent: "explainer", latencyMs: 2_700 },
  ];
}

/** The reviewer suggests a change; the author applies it. */
export function suggestEvents(start: number, spot: Spot): TraceEvent[] {
  const s = spot.suggest!;
  const channel = threadOf(spot.id);
  return [
    { type: "chat", at: start, via: "github", channel, who: "@you", text: `${s.text}\n${s.code.join("\n")}` },
    { type: "chat", at: start + 2_400, via: "github", channel, who: CHANGE.author, text: s.reply },
  ];
}

/** The reviewer replies ok on a spot. */
export function okEvent(start: number, spot: Spot): TraceEvent {
  return { type: "chat", at: start, via: "github", channel: threadOf(spot.id), who: "@you", text: "ok" };
}

/** After the reviewer's last ok: their sign-off, then design in Slack. Times are relative to it. */
export function afterReview(start: number): TraceEvent[] {
  const min = 60_000;
  return [
    { type: "signoff", at: start + 300, role: "Engineer", who: "@you", via: "github", status: "approved", note: `ok on all ${SPOTS.length} spots` },
    { type: "agent.start", at: start + 32 * min, agent: "explainer", task: "Answer @ines in Slack" },
    { type: "chat", at: start + 32 * min, via: "slack", channel: "Slack · @ines", who: "@ines", text: "Does the 'Prices updated' line show when nothing changed?" },
    tool("explainer", start + 32 * min + 400, "code.read", "ui/OrderSummary.tsx, the new line", 300),
    call("explainer", start + 32 * min + 800, 9_200, 2_000, 160, 1_600),
    {
      type: "chat",
      at: start + 32 * min + 2_500,
      via: "slack",
      channel: "Slack · @ines",
      who: "@vera",
      text: "No. It only shows when the service's total differs from the in-house total for that cart. On a timeout it never shows, because the in-house total is used.",
      refs: ["src/ui/OrderSummary.tsx:41"],
    },
    { type: "agent.end", at: start + 32 * min + 2_600, agent: "explainer", latencyMs: 2_600 },
    { type: "signoff", at: start + 36 * min, role: "Design", who: "@ines", via: "slack", status: "approved", note: "Clear. The preview looks right." },
    { type: "rule.eval", at: start + 36 * min + 200, rule: "Vera: sign-off", matched: true, detail: "2 of 2 signed off" },
    { type: "run.end", at: start + 36 * min + 400, status: "ok" },
  ];
}

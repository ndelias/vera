import assert from "node:assert/strict";
import { test } from "node:test";
import { costUsd, createTrace, fromJsonl, record, toJsonl, totals } from "@vera/core";
import { BEFORE_REVIEW, CHANGE, MODEL, SPOTS, WALK, afterReview, askEvents, okEvent, suggestEvents } from "./run.ts";

// A full run: every question asked, the suggestion made, ok on every spot.
function full() {
  const events = [...BEFORE_REVIEW];
  let at = (events.at(-1)?.at ?? 0) + 300;
  for (const s of SPOTS) {
    for (const a of s.asks) {
      events.push(...askEvents(at, s, a));
      at = events.at(-1)!.at + 300;
    }
    if (s.suggest) {
      events.push(...suggestEvents(at, s));
      at = events.at(-1)!.at + 300;
    }
  }
  for (const s of SPOTS.slice(0, -1)) {
    events.push(okEvent(at, s));
    at += 300;
  }
  events.push(okEvent(at, SPOTS.at(-1)!), ...afterReview(at));
  return events;
}

test("the demo run is a valid trace that survives a JSONL round trip", () => {
  const t = createTrace();
  for (const e of full()) record(t, e);
  assert.deepEqual(fromJsonl(toJsonl(t)).events, t.events);
});

test("events are in time order", () => {
  const events = full();
  for (let i = 1; i < events.length; i++) assert.ok(events[i]!.at >= events[i - 1]!.at, `event ${i} goes back in time`);
});

test("every agent that starts also ends", () => {
  const events = full();
  for (const e of events.filter((e) => e.type === "agent.start")) {
    assert.ok(events.some((x) => x.type === "agent.end" && x.agent === e.agent && x.at > e.at), `${e.agent} never ends`);
  }
});

test("costs come from the price table, and a run costs about what a real review does", () => {
  const events = full();
  for (const e of events) {
    if (e.type !== "model.call") continue;
    assert.equal(e.costUsd, costUsd(MODEL, { inputTokens: e.inputTokens, outputTokens: e.outputTokens, cacheReadTokens: e.cacheReadTokens }));
  }
  const t = createTrace();
  for (const e of events) record(t, e);
  const cost = totals(t).costUsd;
  assert.ok(cost > 0.05 && cost < 0.5, `cost ${cost} is outside what Vera's reviews cost (a few cents to about 50)`);
});

test("every changed file is in exactly one walkthrough step, and every spot's file has a Verify step", () => {
  for (const f of CHANGE.files) assert.equal(WALK.filter((s) => s.files.includes(f.path)).length, 1, f.path);
  for (const s of SPOTS) assert.equal(WALK.find((w) => w.files.includes(s.file))?.level, "verify", s.file);
});

test("every answer from Vera cites the code it rests on", () => {
  for (const e of full()) {
    if (e.type === "chat" && e.who === "@vera") assert.ok(e.refs && e.refs.length > 0, e.text);
  }
});

test("the last ok signs off engineering, then design signs off and the check passes", () => {
  const events = full();
  assert.ok(events.some((e) => e.type === "signoff" && e.role === "Engineer" && e.status === "approved"));
  assert.ok(events.some((e) => e.type === "signoff" && e.role === "Design" && e.status === "approved"));
  assert.ok(events.some((e) => e.type === "rule.eval" && e.rule === "Vera: sign-off" && e.matched));
  assert.ok(events.some((e) => e.type === "run.end" && e.status === "ok"));
});

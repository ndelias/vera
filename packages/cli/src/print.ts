// `vera review` in the terminal: the review as text, or as JSON with --json. With Verify (the
// default), it's organized as the pull request comment is: what the change does, the spots that
// need a person (each linked to its lines), and the walkthrough. This is what someone sees
// running Vera on their own, or from their agent (skills/vera). Without Verify, the earlier
// layout: areas, the design decision, where to look, and who to ask.

import { totals } from "@vera/core";
import type { Review } from "./review.ts";
import { briefOf, fileLink } from "./markdown.ts";
import { headline, verifyView, walkthrough } from "./verify.ts";
import { labels } from "./people.ts";
import { lineLabel, sentence, startLine } from "./text.ts";

const ASKED = { ask: "ask", "ask-lead": "ask, as lead", suggest: "possible owner" } as const;
const LEVEL = { verify: "Verify ", skim: "Skim   ", cleared: "Cleared" } as const;
/** The comment's bold, for the terminal. */
const unbold = (s: string) => s.split("**").join("");

/** The pull request, its size, and whether it looks AI-written: the first two lines of either layout. */
function header(r: Review, add: number, del: number): string[] {
  return [
    `Vera · ${r.pull.ref.owner}/${r.pull.ref.repo}#${r.pull.ref.number}: ${r.pull.title}`,
    `  ${r.pull.files.length} ${r.pull.files.length === 1 ? "file" : "files"}, +${add} -${del}${r.ai.length ? ` · likely AI-written: ${r.ai.join("; ")}` : ""}`,
  ];
}

/** What the review cost, and where its trace is. */
function footer(r: Review, tracePath: string, githubCalls: boolean): string {
  const t = totals(r.trace);
  return `$${t.costUsd.toFixed(4)} · ${t.modelCalls} model calls${githubCalls ? ` · ${t.toolCalls} GitHub calls` : ""} · ${(t.latencyMs / 1000).toFixed(1)} s · trace ${tracePath}`;
}

/** The review as text, or as JSON (`json`, which needs Verify: commands/review.ts refuses it without). */
export function printReview(r: Review, tracePath: string, o: { json: boolean; model: string }): void {
  const add = r.pull.files.reduce((n, f) => n + f.additions, 0);
  const del = r.pull.files.reduce((n, f) => n + f.deletions, 0);
  console.log(r.triage ? organized(r, tracePath, add, del, o) : earlier(r, tracePath, add, del));
}

function organized(r: Review, tracePath: string, add: number, del: number, o: { json: boolean; model: string }): string {
  const brief = briefOf(r);
  const every = labels(r.pull.files.map((f) => f.path));
  const link = (f: string, line: number) => fileLink(r.pull.ref, f, line);
  const v = verifyView(r.triage!.hunks, r.triage!.skips, brief.spots, (f) => every.get(f) ?? f, link);
  const walk = r.triage!.steps ? walkthrough(r.triage!.hunks, r.triage!.skips, r.triage!.steps, brief.spots, (f) => every.get(f) ?? f, link) : [];
  if (o.json) {
    const t = totals(r.trace);
    return JSON.stringify({
      pull: { url: `https://github.com/${r.pull.ref.owner}/${r.pull.ref.repo}/pull/${r.pull.ref.number}`, repo: `${r.pull.ref.owner}/${r.pull.ref.repo}`, number: r.pull.ref.number, title: r.pull.title, files: r.pull.files.length, additions: add, deletions: del },
      about: brief.about ?? null,
      headline: unbold(headline(v, brief.spots.length)),
      lines: { total: v.total, spots: v.spotLines, cleared: v.clearedLines },
      spots: brief.spots.map((p) => ({ file: p.file, label: p.label, lines: p.lines, risk: p.risk, what: p.what, why: p.why, url: link(p.file, startLine(p.lines)) })),
      walk: walk.map((s) => ({ title: s.title, level: s.level, explain: s.explain, places: s.places.map((p) => `${p.label} ${p.ranges}`), why: s.why.map((w) => w.reason) })),
      design: r.design?.visible ? r.design.what : null,
      testScreenshots: (r.testShots ?? []).map((s) => ({ path: s.path, page: s.page, variant: s.variant, before: s.before, after: s.after })),
      designChanges: r.design?.visible ? (r.pages?.changes ?? []).map((c) => ({ what: c.what, file: c.file, lines: c.lines, page: c.page, url: link(c.file, startLine(c.lines)) })) : [],
      cost: Number(t.costUsd.toFixed(4)), modelCalls: t.modelCalls, seconds: Number((t.latencyMs / 1000).toFixed(1)), model: o.model,
    }, null, 2);
  }
  const groups = new Set(r.testShots?.map((s) => s.group)).size;
  return [
    ...header(r, add, del),
    "",
    ...(brief.about ? ["What this change does", `  ${brief.about}`, ""] : []),
    unbold(headline(v, brief.spots.length)),
    ...(!r.brief ? ["  (the Briefer gave no answer)"] : brief.spots.flatMap((p, i) => [
      `  ${i + 1}. ${p.risk.toUpperCase().padEnd(6)} ${p.label} ${lineLabel(p.lines)}  ${sentence(p.what)} ${sentence(p.why)}`,
      `     ${link(p.file, startLine(p.lines))}`,
    ])),
    "",
    ...(walk.length ? [
      `Walkthrough · ${walk.length} steps`,
      ...walk.flatMap((s, i) => [
        `  ${String(i + 1).padStart(2)}. [${LEVEL[s.level]}] ${s.title}`,
        `      ${s.explain}`,
        `      ${s.places.map((p) => `${p.label} ${p.ranges}`).join(" · ")}${s.level === "cleared" && s.why.length ? ` · cleared: ${s.why.map((w) => w.reason.toLowerCase()).join(", ")}` : ""}`,
      ]),
      "",
    ] : []),
    ...(r.design?.visible ? [
      `Design call: ${r.design.what}`,
      // Each design change, with where it's made and where it shows (the Action opens a thread on each).
      ...(r.pages?.changes ?? []).map((c, i) => `  ${i + 1}. ${c.what}  ${c.file.split("/").pop()} L${c.lines} · ${c.page || "not on a page"}`),
      "",
    ] : []),
    ...(r.testShots?.length ? [`Your tests' screenshots changed: ${r.testShots.length}, across ${groups} ${groups === 1 ? "page" : "pages"} (${[...new Set(r.testShots.map((s) => s.page))].slice(0, 6).join(", ")}).`, ""] : []),
    footer(r, tracePath, false),
  ].join("\n");
}

/** Without Verify (--no-verify): the layout from before v0.9, with the understanding check. */
function earlier(r: Review, tracePath: string, add: number, del: number): string {
  return [
    ...header(r, add, del),
    `  Owners from ${r.ownership.source === "none" ? "nothing declared" : `${r.ownership.source} (${r.ownership.areas.length} areas, ${r.ownership.people.length} people)`}`,
    ...(r.ownershipError ? [`  .vera.yml skipped: ${r.ownershipError}`] : []),
    "",
    "Touches",
    ...(!r.areas ? ["  (the Mapper gave no answer)"] : r.areas.teams.length ? r.areas.teams.flatMap((a) => [`  ${a.team} (${a.confidence})`, `      ${a.reason}`]) : ["  None of the declared areas fit this change."]),
    "",
    `Design decision: ${r.design ? `${r.design.visible ? "yes" : "no"} (${r.design.confidence}). ${r.design.what}` : "(no answer)"}`,
    "",
    "Where to look first (engineer)",
    ...(!r.brief ? ["  (the Briefer gave no answer)"] : [
      ...(r.brief.summary ? [`  ${r.brief.summary}`] : []),
      ...r.brief.places.flatMap((p, i) => [`  ${i + 1}. ${p.risk.padEnd(6)} ${p.file} ${p.lines}`, `      ${sentence(p.what)} ${p.why}`]),
    ]),
    "",
    ...(r.exam ? ["", `Understanding check (because ${r.exam.why})`, ...r.exam.questions.map((q, i) => `  ${i + 1}. ${q.question}`)] : []),
    "",
    "Who to ask",
    ...(r.plan.asks.length ? r.plan.asks.map((a) => `  ${a.who.padEnd(20)} ${a.role.padEnd(9)} ${ASKED[a.action].padEnd(15)} ${a.why}`) : ["  Nobody named."]),
    ...(r.plan.notes.length ? ["", "Notes", ...r.plan.notes.map((n) => `  ${n}`)] : []),
    "",
    footer(r, tracePath, true),
  ].join("\n");
}

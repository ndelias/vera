#!/usr/bin/env node
// vera review <pull request URL> [--config .vera.yml] [--markdown | --comment | --json] [--no-verify] [--model claude-sonnet-5-5] [--out .vera/runs]
//   --markdown prints the review as a GitHub comment; --comment posts it (or updates Vera's earlier
//   one) and the "Vera: sign-off" check.
// vera sign-off <pull request URL> [--comment-id <id>] [--model claude-sonnet-5-5]
//   Updates the sign-off check from the PR's approvals and `/vera sign-off` comments. Its only
//   model calls grade answers to the understanding check, once each (needs ANTHROPIC_API_KEY).
// vera screens <pull request URL> | --sha <commit> [--preview <url>] [--environment <name>] [--comment-id <id>]
//   Screenshots for a design call, once the pull request's preview is ready (screens.ts). The
//   Action runs it when a host like Vercel reports a finished preview, or someone comments
//   `/vera phone`. Needs playwright-core (VERA_PLAYWRIGHT) and `contents: write`.
//
// review needs ANTHROPIC_API_KEY (your own key; a review costs a few cents to about 50, depending on size).
// GITHUB_TOKEN is optional for reading and raises GitHub's limit from 60 requests an hour;
// posting the comment and the check needs one that can write to the repo.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { secret, toJsonl, totals } from "@vera/core";
import { review, type Review } from "./review.ts";
import { briefOf, fileLink, MARKER, sectionOf, toMarkdown, withSection, type Threads } from "./markdown.ts";
import { foundMark, live, moveMark, type Todo } from "./moves.ts";
import { lookRequest, parseLook } from "@vera/agents/investigate";
import { headline, headlineFor, loadSteps, movedSteps, verifyView, walkthrough, walkthroughSection } from "./verify.ts";
import { parseRecheck, recheckRequest } from "@vera/agents/recheck";
import { labels, people, readBrief } from "./people.ts";
import { message, readSent, sendAll, withSent } from "./slack.ts";
import { CHECK, fromSlack, readPlan, status, statusBlock, toCheck, withStatus } from "./signoff.ts";
import { latestAnswers, open, readExam, readGrades, type Grades, type Understanding } from "./understanding.ts";
import { ANSWER_NOTE, answers, newThreads, pending, refresh, reuse, verifiedEvents } from "./threads.ts";
import { explainRequest, parseExplanation } from "@vera/agents/explainer";
import { refused, sealFor, type Seal } from "./sealed.ts";
import Anthropic from "@anthropic-ai/sdk";
import { gradeRequest, parseJson, type Grade } from "@vera/agents/examiner";
import { ConfigError, counts, parseSignoff, screensConfig, signoff, slackIds, type Screens, type Signoff } from "@vera/rules";
import { client as github, parsePullUrl, type Comment, type Deployed, type LineComment, type Pull, type PullRef, type PullReview } from "@vera/tools/github";
import { BRANCH, designScreens, folderFor, type Taken } from "./screens.ts";
import { askAgain, attach, designers, designEvent, designStates, okReplies, planDesigns, withShots, type Design, type DesignState } from "./design.ts";
import { fileHunks } from "@vera/agents/triage";
import { ACTION_HELP, askHidden, currentPull, explain as plainly, ghInstalled, ghToken, HELP, MISSING_KEY, version } from "./solo.ts";
import { APP_INSTALL, gh as runGh, PR_BODY, pushFiles, readState, setSecret, starterVeraYml, teamPlan, updateWorkflow, WORKFLOW_PATH, workflowFor, fileOn } from "./team.ts";
import { claudeDir, describe as setupLines, install, NEXT, plan as setupPlan, skillSource } from "./setup.ts";
import { findKey, keyFile, saveKey, shown, type KeySource } from "./key.ts";
import { createInterface } from "node:readline/promises";

const USAGE = `Usage: vera review <GitHub pull request URL> [--config .vera.yml] [--markdown | --comment | --json] [--no-verify] [--model claude-sonnet-5-5] [--out .vera/runs]
       vera sign-off <GitHub pull request URL> [--comment-id <id>] [--model claude-sonnet-5-5]
       vera screens <GitHub pull request URL> | --sha <commit> [--preview <url>] [--environment <name>]`;

function optional(name: string): string | undefined {
  try {
    return secret(name);
  } catch {
    return undefined;
  }
}

const WARN = process.env.GITHUB_ACTIONS ? "::warning::" : "";

/** The GitHub App that posts sign-offs from Slack (the `slack-app` input). Not a secret. */
const SLACK_APP = process.env.SLACK_APP?.trim() || undefined;

const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/** The review in the terminal, as the pull request comment organizes it: what the change does,
 * the spots that need a person (each linked to its lines), and the walkthrough. This is what
 * someone sees running Vera on their own, or from their agent (skills/vera). */
function printVerify(r: Review, tracePath: string) {
  const t = totals(r.trace);
  const add = r.pull.files.reduce((n, f) => n + f.additions, 0);
  const del = r.pull.files.reduce((n, f) => n + f.deletions, 0);
  const brief = briefOf(r);
  const every = labels(r.pull.files.map((f) => f.path));
  const link = (f: string, line: number) => fileLink(r.pull.ref, f, line);
  const v = verifyView(r.triage!.hunks, r.triage!.skips, brief.spots, (f) => every.get(f) ?? f, link);
  const walk = r.triage!.steps ? walkthrough(r.triage!.hunks, r.triage!.skips, r.triage!.steps, brief.spots, (f) => every.get(f) ?? f, link) : [];
  const plain = (s: string) => s.split("**").join("");
  const level = { verify: "Verify ", skim: "Skim   ", cleared: "Cleared" } as const;
  const lines = [
    `Vera · ${r.pull.ref.owner}/${r.pull.ref.repo}#${r.pull.ref.number}: ${r.pull.title}`,
    `  ${r.pull.files.length} ${r.pull.files.length === 1 ? "file" : "files"}, +${add} -${del}${r.ai.length ? ` · likely AI-written: ${r.ai.join("; ")}` : ""}`,
    "",
    ...(brief.about ? ["What this change does", `  ${brief.about}`, ""] : []),
    plain(headline(v, brief.spots.length)),
    ...(!r.brief ? ["  (the Briefer gave no answer)"] : brief.spots.flatMap((p, i) => [
      `  ${i + 1}. ${p.risk.toUpperCase().padEnd(6)} ${p.label} L${p.lines.replace(/^L/, "")}  ${sentence(p.what)} ${sentence(p.why)}`,
      `     ${link(p.file, Number(/\d+/.exec(p.lines)?.[0] ?? 0))}`,
    ])),
    "",
    ...(walk.length ? [
      `Walkthrough · ${walk.length} steps`,
      ...walk.flatMap((s, i) => [
        `  ${String(i + 1).padStart(2)}. [${level[s.level]}] ${s.title}`,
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
    ...(r.testShots?.length ? [`Your tests' screenshots changed: ${r.testShots.length}, across ${new Set(r.testShots.map((s) => s.group)).size} ${new Set(r.testShots.map((s) => s.group)).size === 1 ? "page" : "pages"} (${[...new Set(r.testShots.map((s) => s.page))].slice(0, 6).join(", ")}).`, ""] : []),
    `$${t.costUsd.toFixed(4)} · ${t.modelCalls} model calls · ${(t.latencyMs / 1000).toFixed(1)} s · trace ${tracePath}`,
  ];
  if (args.includes("--json")) {
    console.log(JSON.stringify({
      pull: { url: `https://github.com/${r.pull.ref.owner}/${r.pull.ref.repo}/pull/${r.pull.ref.number}`, repo: `${r.pull.ref.owner}/${r.pull.ref.repo}`, number: r.pull.ref.number, title: r.pull.title, files: r.pull.files.length, additions: add, deletions: del },
      about: brief.about ?? null,
      headline: plain(headline(v, brief.spots.length)),
      lines: { total: v.total, spots: v.spotLines, cleared: v.clearedLines },
      spots: brief.spots.map((p) => ({ file: p.file, label: p.label, lines: p.lines, risk: p.risk, what: p.what, why: p.why, url: link(p.file, Number(/\d+/.exec(p.lines)?.[0] ?? 0)) })),
      walk: walk.map((s) => ({ title: s.title, level: s.level, explain: s.explain, places: s.places.map((p) => `${p.label} ${p.ranges}`), why: s.why.map((w) => w.reason) })),
      design: r.design?.visible ? r.design.what : null,
      testScreenshots: (r.testShots ?? []).map((s) => ({ path: s.path, page: s.page, variant: s.variant, before: s.before, after: s.after })),
      designChanges: r.design?.visible ? (r.pages?.changes ?? []).map((c) => ({ what: c.what, file: c.file, lines: c.lines, page: c.page, url: link(c.file, Number(/\d+/.exec(c.lines)?.[0] ?? 0)) })) : [],
      cost: Number(t.costUsd.toFixed(4)), modelCalls: t.modelCalls, seconds: Number((t.latencyMs / 1000).toFixed(1)), model: flag("--model", "claude-sonnet-5-5"),
    }, null, 2));
    return;
  }
  console.log(lines.join("\n"));
}

function print(r: Review, tracePath: string) {
  if (r.triage) return printVerify(r, tracePath);
  if (args.includes("--json")) {
    console.error("vera: --json is the organized review (spots and walkthrough), which --no-verify turns off.");
    process.exit(2);
  }
  const t = totals(r.trace);
  const add = r.pull.files.reduce((n, f) => n + f.additions, 0);
  const del = r.pull.files.reduce((n, f) => n + f.deletions, 0);
  const lines = [
    `Vera · ${r.pull.ref.owner}/${r.pull.ref.repo}#${r.pull.ref.number}: ${r.pull.title}`,
    `  ${r.pull.files.length} ${r.pull.files.length === 1 ? "file" : "files"}, +${add} -${del}${r.ai.length ? ` · likely AI-written: ${r.ai.join("; ")}` : ""}`,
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
    ...(r.plan.asks.length ? r.plan.asks.map((a) => `  ${a.who.padEnd(20)} ${a.role.padEnd(9)} ${{ ask: "ask", "ask-lead": "ask, as lead", suggest: "possible owner" }[a.action].padEnd(15)} ${a.why}`) : ["  Nobody named."]),
    ...(r.plan.notes.length ? ["", "Notes", ...r.plan.notes.map((n) => `  ${n}`)] : []),
    "",
    `$${t.costUsd.toFixed(4)} · ${t.modelCalls} model calls · ${t.toolCalls} GitHub calls · ${(t.latencyMs / 1000).toFixed(1)} s · trace ${tracePath}`,
  ];
  console.log(lines.join("\n"));
}

/** Updates the sign-off check. It's a side job: if the token can't write
 * checks, the review still stands, so this warns instead of failing. */
async function writeCheck(token: string | undefined, ref: PullRef, sha: string, s: Signoff, u?: Understanding) {
  try {
    const url = await github(token).check(ref, sha, CHECK, toCheck(s, u));
    console.log(`Sign-off: ${toCheck(s, u).title} (${url})`);
  } catch (e) {
    const hint = process.env.GITHUB_ACTIONS
      ? " Add `checks: write` to the workflow's permissions."
      : " GitHub only lets apps write checks, so this part works in GitHub Actions, not with a personal token.";
    console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}The ${CHECK} check wasn't updated: ${(e as Error).message}${hint}`);
  }
}

/** Grades the engineer's latest answers to the understanding check, each
 * answer once (grades are kept in Vera's comment). The seal's secret is the
 * repo's Anthropic key, which opens what a good answer covers and grades. */
async function understanding(body: string, seal: Seal, s: Signoff, reviews: PullReview[], comments: Comment[]): Promise<{ u?: Understanding; grades: Grades }> {
  const exam = readExam(body, seal);
  const grades = readGrades(body, seal);
  if (!exam) return { grades };
  const u: Understanding = { questions: exam.questions.length, answered: 0, passed: 0, graded: false, reasons: [] };
  const signer = s.roles.find((r) => r.role === "engineer")?.by;
  const latest = signer ? latestAnswers(signer, exam.at, reviews, comments, MARKER) : null;
  if (!latest) return { u, grades };
  const keys = open(exam.keys, seal.secret);
  const good = keys ? (JSON.parse(keys) as string[]) : null;
  const anthropic = new Anthropic({ apiKey: seal.secret });
  let all = true;
  for (const [n, question] of exam.questions.entries()) {
    const answer = latest.answers.get(n + 1);
    const key = `${latest.id}:${n}`;
    if (!answer) {
      u.reasons.push(`${question} _Not answered._`);
      continue;
    }
    u.answered++;
    if (!(key in grades) && anthropic && good?.[n]) {
      const g = parseJson<Grade>(await anthropic.messages.create(gradeRequest(flag("--model", "claude-sonnet-5-5"), { question, good_answer: good[n]!, cites: [] }, answer)));
      if (g) grades[key] = { pass: g.pass, reason: g.reason };
    }
    const g = grades[key];
    if (!g) all = false;
    else if (g.pass) u.passed++;
    u.reasons.push(`${question} ${g ? `${g.pass ? "✓" : "✗"} ${g.reason}` : "_Not graded yet._"}`);
  }
  u.graded = all;
  if (!all) console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}Some answers weren't graded: ${!keys ? "what a good answer covers couldn't be opened" : "the grader gave no answer"}.`);
  return { u, grades };
}

/** What Vera owes on reviewers' moves (moves.ts): its replies (who can move what, a missing
 * reason, a spot added, a skip over its note), and a second look at each new skip, at most
 * three a run so a burst can't run up the bill. Returns whether it posted anything, so the
 * caller reads the threads again and the moves take effect in this run. */
async function settle(gh: ReturnType<typeof github>, ref: PullRef, pull: Awaited<ReturnType<ReturnType<typeof github>["pull"]>>, brief: NonNullable<ReturnType<typeof readBrief>>, todos: Todo[]): Promise<boolean> {
  const warn = (what: string, err: unknown) => console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}${what}: ${(err as Error).message}`);
  let posted = false;
  for (const t of todos) {
    if (t.kind !== "reply") continue;
    await gh.reply(ref, t.thread, `${t.body}\n\n${t.mark}`).then(() => (posted = true)).catch((e) => warn("Vera's reply to a move wasn't posted", e));
  }
  const apiKey = optional("ANTHROPIC_API_KEY");
  const model = flag("--model", "claude-sonnet-5-5");
  // A verify: is looked into before it's handed over: what the code shows, the lines that settle it,
  // and how much it matters. Without an answer this time, it's looked at again on the next run.
  for (const t of todos.filter((x): x is Extract<Todo, { kind: "look" }> => x.kind === "look").slice(0, 3)) {
    // When whoever asked is the one it's for, it's theirs to check, without naming them twice.
    const self = t.owners.length === 1 && t.owners[0]!.replace(/^@/, "").toLowerCase() === t.by.replace(/^@/, "").toLowerCase();
    const handoff = self
      ? "It's yours to check: reply **ok** here when you have."
      : `${t.tag.length ? `${t.tag.join(", ")}, ` : ""}${t.by} asked for a closer look here. ${t.owners.length ? `It's for ${t.owners.join(", ")}: reply **ok** here when you've checked it.` : "Nobody is named to review this file, so it's for whoever signs off as engineer."}`;
    let body = `${t.by} added this as a spot to verify: ${t.reason}. ${handoff}\n\n${moveMark("added", t.id)}`;
    if (apiKey) {
      const diff = pull.files.find((f) => f.path === t.file)?.patch ?? "";
      const others = pull.files.filter((f) => f.path !== t.file && f.patch).map((f) => ({ path: f.path, patch: f.patch! }));
      const m = await new Anthropic({ apiKey }).messages.create(lookRequest(model, { title: pull.title, about: brief.about ?? null, file: t.file, lines: t.lines, by: t.by, concern: t.reason, diff, others })).catch((e) => (warn("Vera couldn't look into a verify:", e), null));
      const f = m && parseLook(m, pull.files.map((x) => x.path));
      if (!f) continue;
      const places = f.places.length ? f.places : [{ file: t.file, lines: t.lines }];
      const check = places.map((p) => `[\`${p.file.split("/").pop()}\` L${p.lines}](${fileLink(ref, p.file, Number(/\d+/.exec(p.lines)?.[0] ?? 0))} "${p.file}")`).join(" · ");
      const risk = { high: "High risk", medium: "Medium risk", low: "Low risk" }[f.risk];
      body = `**${risk}** · ${f.answer}\n\n**Check:** ${check}\n\n${handoff}\n\n${moveMark("added", t.id)}${foundMark({ places, risk: f.risk })}`;
    }
    await gh.reply(ref, t.thread, body).then(() => (posted = true)).catch((e) => warn("Vera's reply to a verify: wasn't posted", e));
  }
  if (!apiKey) return posted;
  for (const t of todos.filter((x): x is Extract<Todo, { kind: "recheck" }> => x.kind === "recheck").slice(0, 3)) {
    const spot = brief.spots[t.spot]!;
    const diff = pull.files.find((f) => f.path === spot.file)?.patch ?? "";
    const others = pull.files.filter((f) => f.path !== spot.file && f.patch).map((f) => ({ path: f.path, patch: f.patch! }));
    const m = await new Anthropic({ apiKey }).messages.create(recheckRequest(model, { title: pull.title, about: brief.about ?? null, spot, by: t.by, reason: t.reason, diff, others })).catch((e) => (warn("Vera couldn't look again at a skipped spot", e), null));
    const v = m && parseRecheck(m);
    if (!v) continue; // looked at again on the next run
    const body = v.agree
      ? `Agreed, this spot is cleared: ${t.reason}.${t.by.endsWith("(author)") ? "" : ` @${pull.author}, ${t.by} cleared it.`}`
      : `${v.note} If it still doesn't need you, reply **skip:** again and it's cleared anyway.`;
    await gh.reply(ref, t.thread, `${body}\n\n${moveMark(v.agree ? "agree" : "hold", t.id)}`).then(() => (posted = true)).catch((e) => warn("Vera's reply to a skip wasn't posted", e));
  }
  return posted;
}

/** Vera answers a question asked in a spot's thread, and asks the author when only they can tell. */
async function explain(gh: ReturnType<typeof github>, ref: PullRef, pull: Awaited<ReturnType<ReturnType<typeof github>["pull"]>>, brief: NonNullable<ReturnType<typeof readBrief>>, at: number, lines: LineComment[], asker: string, question: number): Promise<void> {
  const apiKey = optional("ANTHROPIC_API_KEY");
  const spot = brief.spots[at]!;
  if (!apiKey || !spot.thread) return;
  // The thread up to the question being answered, so a later reply isn't mistaken for it.
  const all = lines.filter((c) => c.id === spot.thread || c.replyTo === spot.thread).sort((a, b) => a.at.localeCompare(b.at));
  const upTo = all.findIndex((c) => c.id === question);
  const thread = (upTo >= 0 ? all.slice(0, upTo + 1) : all).map((c) => ({ who: c.who, body: c.body }));
  const diff = pull.files.find((f) => f.path === spot.file)?.patch ?? "";
  // The rest of the change too, so an answer can follow a call into another file this pull request changes.
  const others = pull.files.filter((f) => f.path !== spot.file && f.patch).map((f) => ({ path: f.path, patch: f.patch! }));
  const m = await new Anthropic({ apiKey }).messages.create(explainRequest(flag("--model", "claude-sonnet-5-5"), { title: pull.title, about: brief.about ?? null, spot, diff, others, thread }));
  const e = parseExplanation(m);
  if (!e) return console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}Vera had no answer for the question in the thread on ${spot.file}.`);
  const author = e.needsAuthor && asker.toLowerCase() !== pull.author.toLowerCase() ? [`@${pull.author}, can you fill in what Vera can't tell from the code?`] : [];
  await gh.reply(ref, spot.thread, [e.answer, "", ...author, ...(author.length ? [""] : []), ANSWER_NOTE].join("\n"))
    .catch((err) => console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}Vera's answer wasn't posted: ${(err as Error).message}`));
}

/** The design threads for a designer's Slack message. */
const designLinks = (designs: Design[] | undefined, states: DesignState[] | undefined) => {
  const links = (designs ?? []).flatMap((d, i) => (d.threadUrl ? [{ what: d.what, url: d.threadUrl, page: d.page, ok: !!states?.[i]?.ok }] : []));
  return links.length ? { designs: links } : {};
};

/** `/vera phone` on the pull request, from someone who can write to the repo. */
const PHONE = /^\s*\/vera\s+phone\b/im;

/** The screenshots section for a pull request's design call (screens.ts), or null when there's
 * no design call, no finished preview of its latest commit, or no way to take them here. */
async function screensFor(gh: ReturnType<typeof github>, pull: Pull, body: string, seal: Seal, apiKey: string, preview?: Deployed): Promise<Taken | null> {
  const { ref } = pull;
  const repo = { owner: ref.owner, repo: ref.repo };
  // Deployments and the screenshots branch go through the workflow's own token (VERA_REPO_TOKEN,
  // github.token in the Action), so a GitHub App that posts Vera's comments needs no new permissions.
  const repoToken = optional("VERA_REPO_TOKEN");
  const store = repoToken ? github(repoToken) : gh;
  const brief = readBrief(body, seal);
  const design = brief?.design;
  if (!design) {
    console.log(`No design call on #${ref.number}, so no screenshots.`);
    return null;
  }
  const at = preview ?? (await store.preview(repo, pull.headSha).catch(() => null));
  if (!at || at.sha !== pull.headSha) {
    console.log(`No finished preview of ${pull.headSha.slice(0, 7)} yet: the screenshots come when its host reports one.`);
    return null;
  }
  const [files, comments, live] = await Promise.all([store.ownershipFiles(ref, pull.baseRef), gh.comments(ref), store.live(repo, at).catch(() => null)]);
  let config: Screens;
  try {
    config = screensConfig(files.veraYml);
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    console.log(`${WARN}.vera.yml: ${e.message}. Screenshots use the defaults until it's fixed.`);
    config = screensConfig(null);
  }
  const folder = folderFor(ref.number);
  return designScreens({
    pull, design, preview: at, live: live && live.url !== at.url ? live : null, config,
    ...(brief.designs?.length ? { designs: brief.designs } : {}), ...(brief.phone ? { phone: true } : {}),
    phoneAsked: comments.some((c) => c.trusted && PHONE.test(c.body)),
    apiKey, model: flag("--model", "claude-sonnet-5-5"),
    ...(optional("VERCEL_AUTOMATION_BYPASS_SECRET") ? { bypass: optional("VERCEL_AUTOMATION_BYPASS_SECRET")! } : {}),
    save: async (f) => {
      const commit = await store.save(repo, BRANCH, folder, f, `Screenshots for #${ref.number} (${pull.headSha.slice(0, 7)})`);
      return (name) => `https://github.com/${ref.owner}/${ref.repo}/blob/${commit}/${folder}/${name}?raw=true`;
    },
    log: (line) => console.log(line),
  });
}

/** Puts the screenshots in Vera's comment as it is now, so a sign-off saved while they were
 * being taken isn't lost, and each design change's in its thread. */
async function putScreens(gh: ReturnType<typeof github>, ref: PullRef, taken: Taken): Promise<void> {
  const now = (await gh.comments(ref)).find((c) => c.body.includes(MARKER));
  const body = now && withSection(now.body, "screens", taken.section);
  if (body && body !== now.body) console.log(`Screenshots added: ${await gh.comment(ref, body, MARKER)}`);
  // By thread, not by position: a push while they were being taken may have changed the list.
  if (!taken.threads.length) return;
  const lines = await gh.lineComments(ref).catch(() => []);
  for (const { thread, shots } of taken.threads) {
    const root = lines.find((c) => c.id === thread);
    if (!root) continue;
    const next = withShots(root.body, shots);
    if (next !== root.body) await gh.editLine(ref, root.id, next).catch((e) => console.log(`${WARN}A design thread's screenshots weren't added: ${(e as Error).message}`));
  }
}

/** Saving needs `contents: write`; say so plainly rather than as GitHub's 403. */
const screensWarning = (e: unknown) => console.log(`${WARN}No screenshots: ${(e as Error).message}${/403|404/.test((e as Error).message) ? " Screenshots are saved on a vera-screens branch, so the workflow needs contents: write (see SETUP.md)." : ""}`);

const args = process.argv.slice(2);
const flag = (name: string, fallback: string) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1]! : fallback;
};
const command = args[0] ?? "";
if (!command || ["--help", "-h", "help"].includes(command)) {
  console.log(`${HELP}\n\n${ACTION_HELP}`);
  process.exit(0);
}
if (["--version", "-v", "version"].includes(command)) {
  console.log(version());
  process.exit(0);
}
if (command === "setup" && args.includes("--team")) {
  // Vera on a team's repo in one command (team.ts): says what it will do, asks, then saves the key
  // as a secret, opens a pull request with the workflow, and points to the Vera Agents install.
  const yes = args.includes("--yes") || args.includes("-y");
  const ask = async (q: string) => {
    if (yes) return true;
    if (!process.stdin.isTTY) return false;
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const a = await rl.question(q);
    rl.close();
    return /^y(es)?$/i.test(a.trim());
  };
  try {
    if (!ghInstalled() || !ghToken()) {
      console.error("vera: setup --team uses gh, logged in to GitHub: install it (https://cli.github.com), run gh auth login, then try again. Or follow the 5-minute guide: https://github.com/ndelias/vera/blob/main/SETUP.md");
      process.exit(2);
    }
    const repoArg = flag("--repo", "") || undefined;
    const s = readState(repoArg, version());
    console.log(teamPlan(s).join("\n"));
    if (!yes && !process.stdin.isTTY) {
      console.log("\nNothing changed. Run it again in a terminal to answer the questions, or with --yes.");
      process.exit(0);
    }
    if (!(await ask("\nGo ahead? [y/N] "))) {
      console.log("Nothing changed.");
      process.exit(0);
    }
    // The key first, so the pull request's own review can run.
    if (!s.keySet) {
      if (!s.admin) {
        console.log(`\nOnly a repo admin can see or add the key. If the repo doesn't have it yet, send them this, to run with their own key:\n  gh secret set ANTHROPIC_API_KEY --repo ${s.repo}`);
      } else {
        let key = "";
        const mine = findKey();
        const from: Record<KeySource, string> = { VERA_ANTHROPIC_API_KEY: "your VERA_ANTHROPIC_API_KEY", saved: "your saved Vera key", ANTHROPIC_API_KEY: "the ANTHROPIC_API_KEY from your shell" };
        if (mine && !yes && (await ask(`\nUse ${from[mine.from]} for this repo? A team often wants its own key, with its own spending limit. [y/N] `))) key = mine.key;
        if (!key && !yes) key = await askHidden("Paste the Anthropic key for this repo (it won't be shown): ");
        if (!key) {
          console.log(`\nNo key, so nothing changed. Add one yourself, then run this again:\n  gh secret set ANTHROPIC_API_KEY --repo ${s.repo}`);
          process.exit(yes ? 2 : 0);
        }
        if (!/^sk-ant-/.test(key) && !(await ask("That doesn't look like an Anthropic key (they start with sk-ant-). Save it anyway? [y/N] "))) {
          console.log("Nothing changed.");
          process.exit(0);
        }
        setSecret(s.repo, "ANTHROPIC_API_KEY", key);
        console.log("Saved ANTHROPIC_API_KEY as a secret on the repo.");
      }
    }
    // Vercel's bypass key, when previews are locked and it isn't saved yet: optional.
    let bypass = s.bypassSet;
    if (s.vercel && !s.bypassSet && s.admin && !yes) {
      console.log("\nVercel locks previews to your team, so screenshots need its bypass key: in Vercel, your project → Settings → Deployment Protection → Protection Bypass for Automation.");
      const key = await askHidden("Paste it to save it as a secret, or press Enter to skip: ");
      if (key) {
        setSecret(s.repo, "VERCEL_AUTOMATION_BYPASS_SECRET", key);
        bypass = true;
        console.log("Saved VERCEL_AUTOMATION_BYPASS_SECRET.");
      }
    }
    const current = fileOn(s.repo, WORKFLOW_PATH, s.defaultBranch);
    // A workflow from before screenshots: the current one instead, if they say so (their edits to it are replaced).
    const replace = s.old && !yes && (await ask("\nReplace your Vera workflow with the current one, so design calls get screenshots after each deploy? Changes you made to it would be replaced. [y/N] "));
    if (s.old && !replace) console.log(`Keeping your workflow's other lines. For screenshots, compare it with SETUP.md later: https://github.com/ndelias/vera/blob/main/SETUP.md`);
    const workflow = (!replace && current && updateWorkflow(current.text, s.pin, bypass)) || workflowFor(s.pin, bypass);
    if (replace) s.noToken = false; // the current workflow has id-token: write
    const files = [
      ...(s.workflow === "current" && !bypass ? [] : [{ path: WORKFLOW_PATH, text: workflow }]),
      ...(s.starter ? [{ path: ".vera.yml", text: starterVeraYml(s.login) }] : []),
    ];
    if (files.length) {
      const branch = pushFiles(s, files);
      const url = runGh(["pr", "create", "--repo", s.repo, "--base", s.defaultBranch, "--head", branch, "--title", s.workflow === "update" ? "Vera: update to the current release" : "Add Vera", "--body", PR_BODY(s)]);
      console.log(`\nOpened ${url}\nVera reviews it in about a minute. Merge it when you're ready.`);
    } else console.log("\nThe workflow is already current: nothing to open.");
    console.log(`\nLast, one click: install Vera Agents on ${s.repo}, so comments come from Vera:\n  ${APP_INSTALL}`);
    if (s.noToken) console.log("  It only takes effect once the job's permissions include id-token: write (see SETUP.md, step 2).");
    process.exit(0);
  } catch (e) {
    console.error(`vera: ${(e as Error).message}`);
    process.exit(1);
  }
}
if (command === "setup") {
  // Adds the Vera skill to Claude Code (setup.ts), after saying what and where, and asking.
  const source = skillSource();
  if (!source) {
    console.error("vera: this copy of Vera has no skills/vera-review/SKILL.md to install.");
    process.exit(1);
  }
  const skill = readFileSync(source, "utf8");
  const p = setupPlan(claudeDir(), skill);
  const gh = !ghInstalled() ? "missing" : ghToken() ? "in" : "out";
  const had = findKey();
  console.log(setupLines(p, version(), had?.from ?? null, gh, shown()).join("\n"));
  const yes = args.includes("--yes") || args.includes("-y");
  const ask = async (q: string) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const a = await rl.question(q);
    rl.close();
    return /^y(es)?$/i.test(a.trim());
  };
  if (p.action !== "current") {
    if (!yes && !process.stdin.isTTY) {
      console.log("\nNothing written. Run it again with --yes to add it.");
      process.exit(0);
    }
    if (!yes && !(await ask(`\n${p.action === "add" ? "Add" : "Update"} it? [y/N] `))) {
      console.log("Nothing written.");
      process.exit(0);
    }
    install(p, skill);
    console.log(`\n${p.action === "add" ? "Added" : "Updated"}: ${p.target}`);
  }
  // The key, saved for Vera: asked when there's none of Vera's own, or with --key to change it.
  // Only in a terminal, where it can be typed without showing; never with --yes.
  const change = args.includes("--key");
  if ((change || !had || had.from === "ANTHROPIC_API_KEY") && !yes && process.stdin.isTTY) {
    const q = change && had?.from === "saved" ? "Replace Vera's saved Anthropic key?" : "Save an Anthropic key for Vera?";
    if (await ask(`\n${q} It's kept in ${shown()}, which only you can read, and Claude Code never reads it. [y/N] `)) {
      const key = await askHidden("Paste the key (it won't be shown): ");
      if (!key) console.log("No key, so nothing saved.");
      else if (!/^sk-ant-/.test(key) && !(await ask("That doesn't look like an Anthropic key (they start with sk-ant-). Save it anyway? [y/N] "))) console.log("Nothing saved.");
      else {
        saveKey(key, keyFile());
        console.log(`Saved Vera's key in ${shown()}.${had?.from === "ANTHROPIC_API_KEY" ? " Vera uses it from now on; if ANTHROPIC_API_KEY is in your shell profile only for Vera, you can take it out." : ""}`);
        if (process.env.VERA_ANTHROPIC_API_KEY?.trim()) console.log("VERA_ANTHROPIC_API_KEY is set in this shell, and Vera uses that first.");
      }
    }
  } else if (change && !process.stdin.isTTY) {
    console.log("\nTo save a key, run npx vera-agents setup --key in a terminal: it asks for the key without showing it.");
  }
  console.log(`\n${NEXT}`);
  process.exit(0);
}
if (command === "review" && (!args[1] || args[1].startsWith("--"))) {
  // No link: the pull request for the branch this is run on, through gh.
  const found = currentPull();
  if ("error" in found) {
    console.error(`vera: ${found.error}`);
    process.exit(2);
  }
  console.error(`The pull request for this branch: ${found.url}`);
  args.splice(1, 0, found.url);
}
if (!["review", "sign-off", "screens"].includes(command)) {
  console.error(`vera: there's no "${command}" command.\n\n${HELP}`);
  process.exit(2);
}
if (!args[1]) {
  console.error(USAGE);
  process.exit(2);
}

if (args[0] === "screens") {
  const apiKey = optional("ANTHROPIC_API_KEY");
  if (!apiKey) {
    console.log(`${WARN}Without the repo's ANTHROPIC_API_KEY, Vera can't read its comment's records, so no screenshots.`);
    process.exit(0);
  }
  if (/^prod/i.test(flag("--environment", ""))) {
    console.log("A production deployment, not a preview: nothing to photograph.");
    process.exit(0);
  }
  try {
    const gh = github(optional("GITHUB_TOKEN"));
    const sha = flag("--sha", "");
    let refs: PullRef[];
    if (args[1] === "--sha") {
      const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? flag("--repo", "")).split("/");
      if (!owner || !repo || !/^[0-9a-f]{7,40}$/.test(sha)) throw new Error("--sha needs a commit, and GITHUB_REPOSITORY (or --repo owner/name)");
      refs = (await (optional("VERA_REPO_TOKEN") ? github(optional("VERA_REPO_TOKEN")) : gh).pullsFor({ owner, repo }, sha)).map((number) => ({ owner, repo, number, url: `https://github.com/${owner}/${repo}/pull/${number}` }));
      if (!refs.length) console.log(`No open pull request has ${sha.slice(0, 7)} as its latest commit, so no screenshots.`);
    } else refs = [parsePullUrl(args[1])];
    const url = flag("--preview", "");
    const id = Number(flag("--comment-id", ""));
    for (const ref of refs) {
      const [pull, comments] = await Promise.all([gh.pull(ref), gh.comments(ref)]);
      // A /vera phone from someone who can't write to the repo gets a 😕 and nothing more: it
      // never makes Vera spend on the team's key.
      const asked = id ? comments.find((c) => c.id === id && PHONE.test(c.body)) : undefined;
      if (id && !asked?.trusted) {
        if (asked) await gh.react(ref, asked.id, "confused").catch(() => {});
        console.log("That /vera phone came from someone who can't write to the repo (or wasn't found), so no screenshots.");
        continue;
      }
      const vera = comments.find((c) => c.body.includes(MARKER));
      if (!vera) {
        console.log(`Vera hasn't reviewed #${ref.number} yet: its review takes the screenshots when it's done.`);
        continue;
      }
      const preview = sha && /^https:\/\//.test(url) ? { url, environment: flag("--environment", ""), sha, at: "" } : undefined;
      const seal = sealFor(apiKey, ref);
      const taken = await screensFor(gh, pull, vera.body, seal, apiKey, preview).catch((e) => (screensWarning(e), null));
      if (taken) await putScreens(gh, ref, taken);
      // A 👍 tells whoever asked for phone screenshots that Vera read it.
      if (asked) await gh.react(ref, asked.id, "+1").catch(() => {});
    }
  } catch (e) {
    console.error(`vera: ${(e as Error).message}`);
    process.exit(1);
  }
  process.exit(0);
}

if (args[0] === "sign-off") {
  const token = optional("GITHUB_TOKEN");
  try {
    const ref = parsePullUrl(args[1]);
    const gh = github(token);
    const [pull, raw] = await Promise.all([gh.pull(ref), gh.comments(ref)]);
    const vera = raw.find((c) => c.body.includes(MARKER));
    if (!vera) {
      console.log("Vera hasn't reviewed this pull request yet, so there's no sign-off to update.");
      process.exit(0);
    }
    // Anyone who can write to the repo can edit Vera's comment, so its hidden records are
    // signed with the repo's Anthropic key (sealed.ts), and only signed ones are read.
    const apiKey = optional("ANTHROPIC_API_KEY");
    if (!apiKey) {
      console.log(`${WARN}Without the repo's ANTHROPIC_API_KEY, Vera can't check the records in its comment, so the sign-off wasn't updated.`);
      process.exit(0);
    }
    const seal = sealFor(apiKey, ref);
    const bad = refused(vera.body, seal);
    if (bad.length) console.log(`${WARN}Ignored ${bad.join(", ")} in Vera's comment: ${bad.length === 1 ? "it doesn't" : "they don't"} carry Vera's signature for this pull request. The comment was edited, was written by a Vera that didn't sign its records, or ANTHROPIC_API_KEY has changed since; the next push writes ${bad.length === 1 ? "it" : "them"} again.`);
    const asks = readPlan(vera.body, seal);
    if (!asks) {
      console.log(bad.includes("vera-plan") ? "With no plan signed by Vera, there's no sign-off to update until the next push." : "Vera's comment here predates sign-off; its next review adds the check.");
      process.exit(0);
    }
    // Which Slack message went to whom, as Vera signed it: a Slack sign-off or answer counts only from there.
    const sent = readSent(vera.body, seal);
    const { comments, refused: unmatched } = fromSlack(raw, SLACK_APP, sent);
    if (unmatched) console.log(`${WARN}${unmatched} Slack ${unmatched === 1 ? "sign-off didn't" : "sign-offs didn't"} count: ${unmatched === 1 ? "it didn't come" : "they didn't come"} from the Slack conversation Vera has on record for that person. A Slack server deployed before this check doesn't say which conversation; redeploy it.`);
    const reviews = await gh.reviews(ref);
    // A comment from before the blocks per person has no brief, and shows its questions elsewhere.
    const stored = readBrief(vera.body, seal);
    // With Verify, each spot's answers are replies in its thread on the code, and GitHub says who wrote them.
    let lines = stored?.verify || stored?.designs?.some((d) => d.thread) ? await gh.lineComments(ref).catch(() => null) : null;
    // Reviewers' moves first (moves.ts): Vera's owed replies and second looks, then the moves read
    // again, so a skip it agrees with counts in this run. The stored brief stays the Briefer's.
    let brief = stored;
    if (stored?.verify && lines) {
      let lv = live(stored, lines, pull.author, asks, SLACK_APP, sent);
      if (lv.todos.length && (await settle(gh, ref, pull, lv.brief, lv.todos))) {
        lines = (await gh.lineComments(ref).catch(() => null)) ?? lines;
        lv = live(stored, lines, pull.author, asks, SLACK_APP, sent);
      }
      brief = lv.brief;
    }
    const answered = brief?.verify && lines ? answers(brief.spots, lines, SLACK_APP, sent) : null;
    // Design threads: ok in every one signs off design (design.ts).
    const states = brief?.designs && lines ? designStates(brief.designs, lines, asks, pull.author) : undefined;
    const ticks = [...(answered && lines ? verifiedEvents(answered.verified, lines) : []), ...(brief?.designs && states ? designEvent(brief.designs, states) : [])];
    const s = status(asks, pull.author, reviews, comments, MARKER, ticks);
    const { u, grades } = await understanding(vera.body, seal, s, reviews, comments);
    await writeCheck(token, ref, pull.headSha, s, u);
    // The comment's status block too, so it doesn't say "waiting" after someone signed off.
    const exam = brief && readExam(vera.body, seal);
    let body = withStatus(vera.body, statusBlock(s, asks, seal, u, grades, brief ? { brief, exam: exam ? { questions: exam.questions, why: exam.why } : null, ...(answered ? { status: answered.status } : {}), ...(states ? { designs: states } : {}) } : undefined));
    // The headline and walkthrough too, with the moves (a comment from before v0.10 has neither stored).
    if (body && brief && stored?.head) body = withSection(body, "head", [headlineFor(stored.head, brief.spots)]);
    if (body && brief && stored?.steps) body = withSection(body, "walk", walkthroughSection(movedSteps(loadSteps(stored.steps, (f, l) => fileLink(ref, f, l)), brief.spots), brief.spots).slice(0, -1));
    // Each person's Slack message too, when they were sent one.
    const slackToken = optional("SLACK_BOT_TOKEN");
    if (slackToken && brief && Object.keys(sent).length) {
      const pr = { url: ref.url, repo: `${ref.owner}/${ref.repo}`, number: ref.number, title: pull.title, author: pull.author };
      const extra = { ...(brief.summary ? { summary: brief.summary } : {}), ...(brief.ai ? { ai: brief.ai } : {}), ...(brief.walk ? { walk: brief.walk } : {}), ...(exam ? { why: exam.why } : {}), signOff: !!SLACK_APP,
        ...(brief.verify ? { verify: { spots: brief.spots, ...(answered ? { status: answered.status } : {}) } } : {}),
        ...designLinks(brief.designs, states) };
      const { problems } = await sendAll(slackToken, new Map(), people(asks, brief, exam?.questions ?? []), (p) => message(p, pr, s, extra, u), sent);
      for (const p of problems) console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}Slack message not updated for ${p}`);
    }
    if (body && body !== vera.body) await gh.comment(ref, body, MARKER).catch((e) => console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}Vera's comment wasn't updated: ${(e as Error).message}`));
    // Replies in the spots' threads: 👍 on a ✓ that counts, 👀 on a change for the author, and an
    // answer for each question. All of them, not just the reply this run is for: when people reply
    // quickly, GitHub cancels the runs waiting in between, and their replies would go unanswered.
    const id = Number(flag("--comment-id", ""));
    // A 👍 on each design ok that counts.
    if (brief?.designs && states && lines) {
      for (const x of okReplies(brief.designs, states, lines)) {
        const mine = await gh.lineReactions(ref, x).catch(() => null);
        if (mine && !mine.some((m) => m.content === "+1" && m.who.endsWith("[bot]"))) await gh.reactLine(ref, x, "+1").catch(() => {});
      }
    }
    if (brief?.verify && lines) {
      const todo = pending(brief.spots, lines);
      for (const x of todo.react) {
        const mine = await gh.lineReactions(ref, x.id).catch(() => null);
        if (mine && !mine.some((m) => m.content === x.content && m.who.endsWith("[bot]"))) await gh.reactLine(ref, x.id, x.content).catch(() => {});
      }
      // The reply this run is for first; at most three answers a run, so a burst of questions can't run up the bill.
      const asked = [...todo.questions].sort((a, b) => Number(b.id === id) - Number(a.id === id)).slice(0, 3);
      for (const q of asked) await explain(gh, ref, pull, brief, q.spot, lines, q.who, q.id);
    }
    // A thumbs-up tells the person their sign-off counted; a confused face, that it didn't.
    const c = comments.find((x) => x.id === id);
    const roles = c && parseSignoff(c.body);
    if (c && roles) await gh.react(ref, c.id, counts(asks, pull.author, c.who, c.trusted, roles) ? "+1" : "confused").catch(() => {});
  } catch (e) {
    console.error(`vera: ${(e as Error).message}`);
    process.exit(1);
  }
  process.exit(0);
}
const out = flag("--out", ".vera/runs");
// The link first: a typo shouldn't be answered with "set your key".
try {
  parsePullUrl(args[1]);
} catch (e) {
  console.error(`vera: ${(e as Error).message}`);
  process.exit(2);
}
let apiKey: string;
try {
  // In the Action, the repo's secret (ANTHROPIC_API_KEY); on a person's machine, Vera's own key first (key.ts).
  apiKey = process.env.GITHUB_ACTIONS ? secret("ANTHROPIC_API_KEY") : (findKey()?.key ?? secret("ANTHROPIC_API_KEY"));
} catch (e) {
  console.error(process.env.GITHUB_ACTIONS ? (e as Error).message : MISSING_KEY);
  process.exit(2);
}
// On someone's own machine, gh's login stands in for GITHUB_TOKEN, so private repos just work.
let githubToken = optional("GITHUB_TOKEN");
if (!githubToken && !process.env.GITHUB_ACTIONS) {
  githubToken = ghToken() ?? undefined;
  if (githubToken) console.error("Using your GitHub login from gh.");
}
if (process.stderr.isTTY && !args.includes("--comment")) {
  const ref = parsePullUrl(args[1]);
  console.error(`Reviewing ${ref.owner}/${ref.repo}#${ref.number}: Vera reads the change, then its agents look at it together. Usually under a minute.`);
}
const configPath = args.includes("--config") ? flag("--config", "") : "";
let config: string | undefined;
if (configPath) {
  try {
    config = readFileSync(configPath, "utf8");
  } catch {
    console.error(`vera: can't read ${configPath}`);
    process.exit(2);
  }
}
try {
  // Verify spots, the walkthrough and Cleared: the default since v0.9 (studies 08 and 09
  // passed). --no-verify, or the Action's verify: false, keeps the earlier flow with questions.
  const verify = !args.includes("--no-verify") && !/^(false|no|off|0)$/i.test((process.env.VERA_VERIFY ?? "").trim());
  // The design changes from Vera's last review, so the same ones keep their threads.
  const ref0 = parsePullUrl(args[1]);
  const prevBody = args.includes("--comment") ? ((await github(githubToken).comments(ref0).catch(() => [])).find((c) => c.body.includes(MARKER))?.body ?? "") : "";
  const earlier: Design[] = (prevBody && readBrief(prevBody, sealFor(apiKey, ref0))?.designs) || [];
  // Reading the pull request and .vera.yml goes through the workflow's own token when there is one,
  // so an app that posts for Vera (Vera Agents, or the team's own) never needs to read code.
  const readToken = optional("VERA_REPO_TOKEN") ?? githubToken;
  const r = await review(args[1], { apiKey, model: flag("--model", "claude-sonnet-5-5"), ...(readToken ? { githubToken: readToken } : {}), ...(config !== undefined ? { config } : {}), verify,
    ...(earlier.length ? { earlier: earlier.map((d) => ({ what: d.what, file: d.file, lines: d.lines, page: d.page })) } : {}) });
  mkdirSync(out, { recursive: true });
  const path = join(out, `${r.trace.events[0]?.type === "run.start" ? r.trace.events[0].runId : Date.now()}.jsonl`);
  writeFileSync(path, toJsonl(r.trace));
  if (args.includes("--comment")) {
    // Sign-offs from before this push still count, so they're read first.
    const gh = github(githubToken);
    // If they can't be read, the review is still posted, showing everyone as waiting,
    // but the check is left as it was rather than reset; the next sign-off corrects both.
    const read = await Promise.all([gh.reviews(r.pull.ref), gh.comments(r.pull.ref)]).catch(() => null);
    const seal = sealFor(apiKey, r.pull.ref);
    const before = read?.[1].find((c) => c.body.includes(MARKER))?.body ?? "";
    // Which Slack message went to whom, as Vera signed it: a Slack answer counts only from there.
    const prior = readSent(before, seal);
    // With Verify, each spot gets a thread on its lines: the one from before when the spot
    // is still there (so a push keeps the conversation), or a new one.
    let threads: Threads | undefined;
    if (r.triage) {
      const spots = briefOf(r).spots;
      let lines = await gh.lineComments(r.pull.ref);
      const fresh = newThreads(spots, r.triage.hunks, reuse(spots, lines));
      if (fresh.length) {
        await gh.startThreads(r.pull.ref, r.pull.headSha, fresh).catch((e) => console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}Vera's spots weren't posted on the code: ${(e as Error).message}`));
        lines = await gh.lineComments(r.pull.ref);
      }
      threads = { comments: lines, ids: reuse(spots, lines), ...(SLACK_APP ? { app: SLACK_APP, sent: prior } : {}) };
      // Threads from earlier reviews: current labels on the reused ones, "no longer flagged" on the rest.
      for (const e of refresh(spots, lines, threads.ids)) {
        await gh.editLine(r.pull.ref, e.id, e.body).catch((err) => console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}A thread from an earlier review wasn't updated: ${(err as Error).message}`));
      }
    }
    // Design threads (design.ts): one per design change, on its lines, carried over from the last
    // review when it's the same change; asked again when this push changed its lines.
    let designs: Design[] | undefined;
    let states: DesignState[] | undefined;
    const changes = r.design?.visible ? r.pages?.changes : [];
    if (changes && (changes.length || earlier.some((d) => d.thread))) {
      const warn = (what: string, e: unknown) => console.log(`${WARN}${what}: ${(e as Error).message}`);
      let lines = threads?.comments ?? (await gh.lineComments(r.pull.ref).catch(() => null));
      if (lines) {
        const hunks = r.triage?.hunks ?? fileHunks(r.pull.files.map((f) => ({ path: f.path, patch: f.patch ?? null })));
        const patches = new Map(r.pull.files.map((f) => [f.path, f.patch ?? ""]));
        const who = designers(r.plan.asks);
        const plan = planDesigns(changes, earlier, lines, hunks, patches, who, new Date().toISOString(), !!r.testShots?.length);
        if (plan.start.length) {
          await gh.startThreads(r.pull.ref, r.pull.headSha, plan.start).catch((e) => warn("Vera's design threads weren't posted on the code", e));
          lines = await gh.lineComments(r.pull.ref).catch(() => lines!);
        }
        designs = attach(plan.designs, plan.start, lines);
        for (const a of plan.again) await gh.reply(r.pull.ref, a.thread, askAgain(r.pull.headSha, who)).catch((e) => warn("Vera didn't ask again in a design thread", e));
        for (const e of plan.edits) await gh.editLine(r.pull.ref, e.id, e.body).catch((err) => warn("A design thread from an earlier review wasn't updated", err));
        states = designStates(designs, lines, r.plan.asks, r.pull.author);
        if (threads) threads = { ...threads, comments: lines };
      }
    } else if (!r.pages && earlier.length && r.design?.visible) designs = earlier; // no answer from the pick this time: keep the last ones
    // Engineers who already answered ok on all their spots stay signed off, as approvals do,
    // with reviewers' moves (moves.ts) applied: a cleared spot is done, an added one waits.
    const moved = threads ? live(briefOf(r, threads), threads.comments, r.pull.author, r.plan.asks, SLACK_APP, prior).brief : null;
    const done = [...(threads && moved ? verifiedEvents(answers(moved.spots, threads.comments, SLACK_APP, prior).verified, threads.comments) : []), ...(designs && states ? designEvent(designs, states) : [])];
    const s = read && status(r.plan.asks, r.pull.author, read[0], fromSlack(read[1], SLACK_APP, prior).comments, MARKER, done);
    // New questions mean earlier answers don't count; the engineer answers these ones.
    const u: Understanding | undefined = r.exam ? { questions: r.exam.questions.length, answered: 0, passed: 0, graded: false, reasons: [] } : undefined;
    let body = toMarkdown(r, seal, s ?? undefined, u, threads, designs, states);
    // The screenshots from the last push stay until the new preview's replace them.
    const shots = sectionOf(before, "screens");
    if (shots?.length) body = withSection(body, "screens", shots);
    const slackToken = optional("SLACK_BOT_TOKEN");
    if (slackToken) {
      // The stored brief with reviewers' moves applied, so Slack shows what the comment shows.
      const stored = readBrief(body, seal)!;
      const brief = threads ? live(stored, threads.comments, r.pull.author, r.plan.asks, SLACK_APP, prior).brief : stored;
      const everyone = people(r.plan.asks, brief, r.exam?.questions.map((q) => q.question) ?? []);
      const pr = { url: r.pull.ref.url, repo: `${r.pull.ref.owner}/${r.pull.ref.repo}`, number: r.pull.ref.number, title: r.pull.title, author: r.pull.author };
      const now = s ?? signoff(r.plan.asks, r.pull.author, []);
      const extra = { ...(brief.summary ? { summary: brief.summary } : {}), ...(brief.ai ? { ai: brief.ai } : {}), ...(brief.walk ? { walk: brief.walk } : {}), ...(r.exam ? { why: r.exam.why } : {}), signOff: !!SLACK_APP,
        ...(brief.verify && threads ? { verify: { spots: brief.spots, status: answers(brief.spots, threads.comments, SLACK_APP, prior).status } } : {}),
        ...designLinks(brief.designs, states) };
      const ids = slackIds(r.ownership);
      const { sent, problems } = await sendAll(slackToken, ids, everyone, (p) => message(p, pr, now, extra, u), prior);
      body = withSent(body, sent, seal);
      // .vera.yml comes from the branch the PR merges into, so an ID added in this PR only counts once it's merged.
      const noId = everyone.filter((p) => !ids.has(p.who.toLowerCase())).length;
      console.log(`Slack: ${Object.keys(sent).length} of ${everyone.length} ${everyone.length === 1 ? "person" : "people"} messaged${noId ? ` (${noId} with no slack ID in .vera.yml on ${r.pull.baseRef}, the branch this merges into)` : ""}.`);
      for (const p of problems) console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}Slack message not sent to ${p}`);
    } else body = withSent(body, prior, seal);
    console.log(`Posted: ${await gh.comment(r.pull.ref, body, MARKER)}`);
    if (s) await writeCheck(githubToken, r.pull.ref, r.pull.headSha, s, u);
    else console.log(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}Couldn't read the PR's reviews, so the ${CHECK} check wasn't updated.`);
    // When the preview finished before this review, its "ready" has come and gone: the review takes the screenshots.
    if (r.design?.visible && process.env.GITHUB_ACTIONS) {
      const taken = await screensFor(gh, r.pull, body, seal, apiKey).catch((e) => (screensWarning(e), null));
      if (taken) await putScreens(gh, r.pull.ref, taken);
    }
  } else if (args.includes("--markdown")) {
    console.log(toMarkdown(r, sealFor(apiKey, r.pull.ref)));
  } else {
    print(r, path);
  }
} catch (e) {
  console.error(`vera: ${plainly(e)}`);
  process.exit(1);
}

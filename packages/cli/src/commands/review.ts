// `vera review`: the review, printed in the terminal (or as JSON or Markdown), or posted with
// --comment as Vera's comment, the spots' and design threads, and the sign-off check. Moved out
// of main.ts unchanged (3 Dec 2026).

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { secret, toJsonl, totals } from "@vera/core";
import { review, type Review } from "../review.ts";
import { briefOf, fileLink, MARKER, sectionOf, toMarkdown, withSection, type Threads } from "../markdown.ts";
import { live } from "../moves.ts";
import { headline, verifyView, walkthrough } from "../verify.ts";
import { labels, people, readBrief } from "../people.ts";
import { message, readSent, sendAll, withSent } from "../slack.ts";
import { CHECK, fromSlack, status } from "../signoff.ts";
import { type Understanding } from "../understanding.ts";
import { answers, newThreads, refresh, reuse, verifiedEvents } from "../threads.ts";
import { sealFor } from "../sealed.ts";
import { signoff, slackIds } from "@vera/rules";
import { client as github, parsePullUrl } from "@vera/tools/github";
import { askAgain, attach, designers, designEvent, designStates, planDesigns, type Design, type DesignState } from "../design.ts";
import { fileHunks } from "@vera/agents/triage";
import { explain as plainly, ghToken, MISSING_KEY } from "../solo.ts";
import { findKey } from "../key.ts";
import { args, flag, optional, WARN, SLACK_APP, sentence } from "../cli.ts";
import { putScreens, screensFor, screensWarning } from "./screens.ts";
import { designLinks, writeCheck } from "./sign-off.ts";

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

/** `vera review`: reads the pull request, then prints the review, or posts it with --comment. */
export async function runReview(): Promise<void> {
  const out = flag("--out", ".vera/runs");
  // The link first: a typo shouldn't be answered with "set your key".
  try {
    parsePullUrl(args[1]!);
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
    const ref = parsePullUrl(args[1]!);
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
    const ref0 = parsePullUrl(args[1]!);
    const prevBody = args.includes("--comment") ? ((await github(githubToken).comments(ref0).catch(() => [])).find((c) => c.body.includes(MARKER))?.body ?? "") : "";
    const earlier: Design[] = (prevBody && readBrief(prevBody, sealFor(apiKey, ref0))?.designs) || [];
    // Reading the pull request and .vera.yml goes through the workflow's own token when there is one,
    // so an app that posts for Vera (Vera Agents, or the team's own) never needs to read code.
    const readToken = optional("VERA_REPO_TOKEN") ?? githubToken;
    const r = await review(args[1]!, { apiKey, model: flag("--model", "claude-sonnet-5-5"), ...(readToken ? { githubToken: readToken } : {}), ...(config !== undefined ? { config } : {}), verify,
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
}

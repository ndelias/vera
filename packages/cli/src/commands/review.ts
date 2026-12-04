// `vera review`: the review, printed in the terminal (or as JSON or Markdown, print.ts), or posted
// with --comment as Vera's comment, the spots' and design threads, and the sign-off check.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { secret, toJsonl } from "@vera/core";
import { review, type Review } from "../review.ts";
import { briefOf, MARKER, toMarkdown, type Threads } from "../markdown.ts";
import { sectionOf, withSection } from "../comments.ts";
import { live } from "../moves.ts";
import { readBrief } from "../people.ts";
import { readSent, withSent, type Sent } from "../slack.ts";
import { CHECK } from "../signoff.ts";
import { type Understanding } from "../understanding.ts";
import { newThreads, refresh, reuse } from "../threads.ts";
import { sealFor } from "../sealed.ts";
import { signoff, slackIds } from "@vera/rules";
import { client as github, parsePullUrl, type GitHub, type PullRef } from "@vera/tools/github";
import { askAgain, attach, designers, designStates, planDesigns, type Design, type DesignState } from "../design.ts";
import { fileHunks } from "@vera/agents/triage";
import { MISSING_KEY } from "../solo.ts";
import { ghToken } from "../terminal.ts";
import { findKey, runsDir, shown } from "../key.ts";
import { args, flag, model, optional, SLACK_APP, warn } from "../cli.ts";
import { printReview } from "../print.ts";
import { putScreens, screensFor, screensWarning } from "./screens.ts";
import { writeCheck } from "./sign-off.ts";
import { signedOff, updateSlack } from "../flow.ts";

/** With Verify, each spot gets a thread on its lines: the one from before when the spot is still
 * there (so a push keeps the conversation), or a new one. Threads from earlier reviews get current
 * labels when reused, and say "no longer flagged" when not. */
async function postSpotThreads(gh: GitHub, r: Review, sent: Sent): Promise<Threads> {
  const spots = briefOf(r).spots;
  let lines = await gh.lineComments(r.pull.ref);
  const fresh = newThreads(spots, r.triage!.hunks, reuse(spots, lines));
  if (fresh.length) {
    await gh.startThreads(r.pull.ref, r.pull.headSha, fresh).catch((e) => warn("Vera's spots weren't posted on the code", e));
    lines = await gh.lineComments(r.pull.ref);
  }
  const threads: Threads = { comments: lines, ids: reuse(spots, lines), ...(SLACK_APP ? { app: SLACK_APP, sent } : {}) };
  for (const e of refresh(spots, lines, threads.ids)) {
    await gh.editLine(r.pull.ref, e.id, e.body).catch((err) => warn("A thread from an earlier review wasn't updated", err));
  }
  return threads;
}

/** Design threads (design.ts): one per design change, on its lines, carried over from the last
 * review (`earlier`) when it's the same change; asked again when this push changed its lines.
 * `lines`: the comments on the code, when the spots' threads already read them; returned with
 * the new threads in, for the sign-off. */
async function postDesignThreads(gh: GitHub, r: Review, earlier: Design[], read: LineComments | undefined):
  Promise<{ designs?: Design[]; states?: DesignState[]; lines?: LineComments }> {
  const changes = r.design?.visible ? r.pages?.changes : [];
  if (!changes || (!changes.length && !earlier.some((d) => d.thread))) {
    // No answer from the pick this time: keep the last ones.
    return !r.pages && earlier.length && r.design?.visible ? { designs: earlier } : {};
  }
  let lines = read ?? (await gh.lineComments(r.pull.ref).catch(() => null));
  if (!lines) return {};
  const hunks = r.triage?.hunks ?? fileHunks(r.pull.files.map((f) => ({ path: f.path, patch: f.patch ?? null })));
  const patches = new Map(r.pull.files.map((f) => [f.path, f.patch ?? ""]));
  const who = designers(r.plan.asks);
  const plan = planDesigns(changes, earlier, lines, hunks, patches, who, new Date().toISOString(), !!r.testShots?.length);
  if (plan.start.length) {
    await gh.startThreads(r.pull.ref, r.pull.headSha, plan.start).catch((e) => warn("Vera's design threads weren't posted on the code", e));
    const before = lines;
    lines = await gh.lineComments(r.pull.ref).catch(() => before);
  }
  const designs = attach(plan.designs, plan.start, lines);
  for (const a of plan.again) await gh.reply(r.pull.ref, a.thread, askAgain(r.pull.headSha, who)).catch((e) => warn("Vera didn't ask again in a design thread", e));
  for (const e of plan.edits) await gh.editLine(r.pull.ref, e.id, e.body).catch((err) => warn("A design thread from an earlier review wasn't updated", err));
  return { designs, states: designStates(designs, lines, r.plan.asks, r.pull.author), lines };
}
type LineComments = Threads["comments"];

/** `vera review`: reads the pull request, then prints the review, or posts it with --comment. */
export async function runReview(): Promise<number> {
  const out = flag("--out", runsDir());
  // The link first: a typo shouldn't be answered with "set your key".
  let ref: PullRef;
  try {
    ref = parsePullUrl(args[1]!);
  } catch (e) {
    console.error(`vera: ${(e as Error).message}`);
    return 2;
  }
  // Verify spots, the walkthrough and Cleared: the default since v0.9 (studies 08 and 09
  // passed). --no-verify, or the Action's verify: false, keeps the earlier flow with questions.
  const verify = !args.includes("--no-verify") && !/^(false|no|off|0)$/i.test((process.env.VERA_VERIFY ?? "").trim());
  // Before the review runs, so it isn't paid for and then refused.
  if (args.includes("--json") && !verify) {
    console.error("vera: --json is the organized review (spots and walkthrough), which --no-verify turns off.");
    return 2;
  }
  let apiKey: string;
  try {
    // In the Action, the repo's secret (ANTHROPIC_API_KEY); on a person's machine, Vera's own key first (key.ts).
    apiKey = process.env.GITHUB_ACTIONS ? secret("ANTHROPIC_API_KEY") : (findKey()?.key ?? secret("ANTHROPIC_API_KEY"));
  } catch (e) {
    console.error(process.env.GITHUB_ACTIONS ? (e as Error).message : MISSING_KEY);
    return 2;
  }
  // On someone's own machine, gh's login stands in for GITHUB_TOKEN, so private repos just work.
  let githubToken = optional("GITHUB_TOKEN");
  if (!githubToken && !process.env.GITHUB_ACTIONS) {
    githubToken = ghToken() ?? undefined;
    if (githubToken) console.error("Using your GitHub login from gh.");
  }
  if (process.stderr.isTTY && !args.includes("--comment")) {
    console.error(`Reviewing ${ref.owner}/${ref.repo}#${ref.number}: Vera reads the change, then its agents look at it together. Usually under a minute.`);
  }
  const configPath = args.includes("--config") ? flag("--config", "") : "";
  let config: string | undefined;
  if (configPath) {
    try {
      config = readFileSync(configPath, "utf8");
    } catch {
      console.error(`vera: can't read ${configPath}`);
      return 2;
    }
  }
  const gh = github(githubToken);
  const seal = sealFor(apiKey, ref);
  // The design changes from Vera's last review, so the same ones keep their threads. (Its comment
  // is read again after the review: a sign-off can land in the minute the review takes.)
  const prevBody = args.includes("--comment") ? ((await gh.comments(ref).catch(() => [])).find((c) => c.body.includes(MARKER))?.body ?? "") : "";
  const earlier: Design[] = (prevBody && readBrief(prevBody, seal)?.designs) || [];
  // Reading the pull request and .vera.yml goes through the workflow's own token when there is one,
  // so an app that posts for Vera (Vera Agents, or the team's own) never needs to read code.
  const readToken = optional("VERA_REPO_TOKEN") ?? githubToken;
  const r = await review(args[1]!, { apiKey, model: model(), ...(readToken ? { githubToken: readToken } : {}), ...(config !== undefined ? { config } : {}), verify,
    ...(earlier.length ? { earlier: earlier.map((d) => ({ what: d.what, file: d.file, lines: d.lines, page: d.page })) } : {}) });
  // Private like the key beside it: a run log holds the pull request's code.
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const path = join(out, `${r.trace.events[0]?.type === "run.start" ? r.trace.events[0].runId : Date.now()}.jsonl`);
  writeFileSync(path, toJsonl(r.trace));
  if (args.includes("--comment")) {
    // Sign-offs from before this push still count, so they're read first.
    // If they can't be read, the review is still posted, showing everyone as waiting,
    // but the check is left as it was rather than reset; the next sign-off corrects both.
    const read = await Promise.all([gh.reviews(r.pull.ref), gh.comments(r.pull.ref)]).catch(() => null);
    const before = read?.[1].find((c) => c.body.includes(MARKER))?.body ?? "";
    // Which Slack message went to whom, as Vera signed it: a Slack answer counts only from there.
    const prior = readSent(before, seal);
    let threads = r.triage ? await postSpotThreads(gh, r, prior) : undefined;
    const { designs, states, lines } = await postDesignThreads(gh, r, earlier, threads?.comments);
    if (threads && lines) threads = { ...threads, comments: lines };
    // Engineers who already answered ok on all their spots stay signed off, as approvals do,
    // with reviewers' moves (moves.ts) applied: a cleared spot is done, an added one waits.
    const moved = threads ? live(briefOf(r, threads), threads.comments, r.pull.author, r.plan.asks, SLACK_APP, prior).brief : null;
    const s = read && signedOff({ asks: r.plan.asks, author: r.pull.author, reviews: read[0], comments: read[1], app: SLACK_APP, sent: prior,
      spots: moved?.spots, lines: threads?.comments, designs, states }).s;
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
      const ids = slackIds(r.ownership);
      const { sent, problems, everyone } = await updateSlack({ token: slackToken, ids, ref: r.pull.ref, title: r.pull.title, author: r.pull.author, asks: r.plan.asks, brief,
        exam: r.exam ? { questions: r.exam.questions.map((q) => q.question), why: r.exam.why } : null, s: s ?? signoff(r.plan.asks, r.pull.author, []), u,
        lines: threads?.comments, states, app: SLACK_APP, sent: prior });
      body = withSent(body, sent, seal);
      // .vera.yml comes from the branch the PR merges into, so an ID added in this PR only counts once it's merged.
      const noId = everyone.filter((p) => !ids.has(p.who.toLowerCase())).length;
      console.log(`Slack: ${Object.keys(sent).length} of ${everyone.length} ${everyone.length === 1 ? "person" : "people"} messaged${noId ? ` (${noId} with no slack ID in .vera.yml on ${r.pull.baseRef}, the branch this merges into)` : ""}.`);
      for (const p of problems) warn(`Slack message not sent to ${p}`);
    } else body = withSent(body, prior, seal);
    console.log(`Posted: ${await gh.comment(r.pull.ref, body, MARKER)}`);
    if (s) await writeCheck(githubToken, r.pull.ref, r.pull.headSha, s, u);
    else warn(`Couldn't read the PR's reviews, so the ${CHECK} check wasn't updated.`);
    // When the preview finished before this review, its "ready" has come and gone: the review takes the screenshots.
    if (r.design?.visible && process.env.GITHUB_ACTIONS) {
      const taken = await screensFor(gh, r.pull, body, seal, apiKey).catch((e) => (screensWarning(e), null));
      if (taken) await putScreens(gh, r.pull.ref, taken);
    }
  } else if (args.includes("--markdown")) {
    console.log(toMarkdown(r, seal));
  } else {
    printReview(r, shown(path), { json: args.includes("--json"), model: model() });
  }
  return 0;
}

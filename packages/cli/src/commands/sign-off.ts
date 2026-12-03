// `vera sign-off`: updates the sign-off check and Vera's comment from approvals, `/vera sign-off`,
// and replies in the spots' and design threads; settles reviewers' moves (moves.ts) and answers
// questions. Its only model calls grade understanding answers, look into a verify:, look again at a
// skip, and answer questions. Moved out of main.ts unchanged (3 Dec 2026).

import { fileLink, MARKER, withSection } from "../markdown.ts";
import { foundMark, live, moveMark, type Todo } from "../moves.ts";
import { lookRequest, parseLook } from "@vera/agents/investigate";
import { headlineFor, loadSteps, movedSteps, walkthroughSection } from "../verify.ts";
import { parseRecheck, recheckRequest } from "@vera/agents/recheck";
import { people, readBrief } from "../people.ts";
import { message, readSent, sendAll } from "../slack.ts";
import { CHECK, fromSlack, readPlan, status, statusBlock, toCheck, withStatus } from "../signoff.ts";
import { latestAnswers, open, readExam, readGrades, type Grades, type Understanding } from "../understanding.ts";
import { ANSWER_NOTE, answers, pending, verifiedEvents } from "../threads.ts";
import { explainRequest, parseExplanation } from "@vera/agents/explainer";
import { refused, sealFor, type Seal } from "../sealed.ts";
import Anthropic from "@anthropic-ai/sdk";
import { gradeRequest, parseJson, type Grade } from "@vera/agents/examiner";
import { counts, parseSignoff, type Signoff } from "@vera/rules";
import { client as github, parsePullUrl, type Comment, type LineComment, type PullRef, type PullReview } from "@vera/tools/github";
import { designEvent, designStates, okReplies, type Design, type DesignState } from "../design.ts";
import { args, flag, optional, WARN, SLACK_APP } from "../cli.ts";

/** Updates the sign-off check. It's a side job: if the token can't write
 * checks, the review still stands, so this warns instead of failing. */
export async function writeCheck(token: string | undefined, ref: PullRef, sha: string, s: Signoff, u?: Understanding) {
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
export const designLinks = (designs: Design[] | undefined, states: DesignState[] | undefined) => {
  const links = (designs ?? []).flatMap((d, i) => (d.threadUrl ? [{ what: d.what, url: d.threadUrl, page: d.page, ok: !!states?.[i]?.ok }] : []));
  return links.length ? { designs: links } : {};
};

/** `vera sign-off`: the check, the comment's status, Slack, and replies in the threads. */
export async function runSignOff(): Promise<void> {
  const token = optional("GITHUB_TOKEN");
  try {
    const ref = parsePullUrl(args[1]!);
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

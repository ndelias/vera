// What a review (commands/review.ts) and a sign-off run (commands/sign-off.ts) both do after
// reading the pull request: count who has signed off, and update each person's Slack message.
// One copy, so a sign-off run never says something different from the review before it.

import type { Ask, Signoff } from "@vera/rules";
import type { Comment, LineComment, PullRef, PullReview } from "@vera/tools/github";
import { designEvent, type Design, type DesignState } from "./design.ts";
import { MARKER } from "./markdown.ts";
import { people, type Brief, type Spot } from "./people.ts";
import { fromSlack, status } from "./signoff.ts";
import { message, sendAll, type DesignLink, type Sent } from "./slack.ts";
import { answers, verifiedEvents } from "./threads.ts";
import type { Understanding } from "./understanding.ts";
import { designState } from "./view.ts";

/** Who has signed off: approvals and `/vera sign-off` comments (from Slack, only through the
 * conversation Vera has on record), ok on all of someone's spots, and ok in every design thread.
 * `comments`: the pull request's comments with those from Slack counted only from there, and
 * `refused`: how many from Slack didn't. */
export function signedOff(o: {
  asks: Ask[]; author: string; reviews: PullReview[]; comments: Comment[]; app: string | undefined; sent: Sent;
  /** With Verify, the spots with reviewers' moves applied, and the threads' comments. */
  spots?: Spot[] | undefined; lines?: LineComment[] | null | undefined;
  designs?: Design[] | undefined; states?: DesignState[] | undefined;
}): { s: Signoff; answered: ReturnType<typeof answers> | null; comments: Comment[]; refused: number } {
  const answered = o.spots && o.lines ? answers(o.spots, o.lines, o.app, o.sent) : null;
  const ticks = [...(answered && o.lines ? verifiedEvents(answered.verified, o.lines) : []), ...(o.designs && o.states ? designEvent(o.designs, o.states) : [])];
  const slack = fromSlack(o.comments, o.app, o.sent);
  return { s: status(o.asks, o.author, o.reviews, slack.comments, MARKER, ticks), answered, comments: slack.comments, refused: slack.refused };
}

/** The design threads for a designer's Slack message, with where each stands. */
export function designLinks(designs: Design[] | undefined, states: DesignState[] | undefined): { designs?: DesignLink[] } {
  const links = (designs ?? []).flatMap((d, i) => (d.threadUrl ? [{ what: d.what, url: d.threadUrl, page: d.page, state: designState(states?.[i]) }] : []));
  return links.length ? { designs: links } : {};
}

/** Sends or updates each person's Slack message, showing what Vera's comment shows. `ids` are the
 * Slack IDs from .vera.yml; with none, only messages already sent are updated. */
export async function updateSlack(o: {
  token: string; ids: Map<string, string>; ref: PullRef; title: string; author: string; asks: Ask[];
  /** The brief with reviewers' moves applied. */
  brief: Brief; exam: { questions: string[]; why: string } | null; s: Signoff; u?: Understanding | undefined;
  lines?: LineComment[] | null | undefined; states?: DesignState[] | undefined; app: string | undefined; sent: Sent;
}): Promise<{ sent: Sent; problems: string[]; everyone: ReturnType<typeof people> }> {
  const { brief } = o;
  const pr = { url: o.ref.url, repo: `${o.ref.owner}/${o.ref.repo}`, number: o.ref.number, title: o.title, author: o.author };
  const extra = {
    ...(brief.summary ? { summary: brief.summary } : {}), ...(brief.ai ? { ai: brief.ai } : {}), ...(brief.walk ? { walk: brief.walk } : {}),
    ...(o.exam ? { why: o.exam.why } : {}), signOff: !!o.app,
    ...(brief.verify ? { verify: { spots: brief.spots, ...(o.lines ? { status: answers(brief.spots, o.lines, o.app, o.sent).status } : {}) } } : {}),
    ...designLinks(brief.designs, o.states),
  };
  const everyone = people(o.asks, brief, o.exam?.questions ?? []);
  const { sent, problems } = await sendAll(o.token, o.ids, everyone, (p) => message(p, pr, o.s, extra, o.u), o.sent);
  return { sent, problems, everyone };
}

// Vera in Slack, stage 1 (Nahuel's calls, 5 Nov 2026): each person asked
// gets their block from the comment as a direct message from the team's
// Slack app, and later runs update that message rather than send another.
// Which message is whose is kept hidden in Vera's comment, so there's no
// database. With the server (apps/slack) and its GitHub App (the
// `slack-app` input), the message also has a Sign off button; without
// them, it says to answer and sign off on the pull request.

import { SIGN_OFF_ACTION, SPOT_CHANGE, SPOT_EXPLAIN, SPOT_SKIP, SPOT_VERIFIED, type Signoff } from "@vera/rules";
import type { Spot } from "./people.ts";
import type { SpotStatus } from "./threads.ts";
import type { Person } from "./people.ts";
import { pattern, record, readRecord, type Seal } from "./sealed.ts";
import { describe, type Understanding } from "./understanding.ts";

/** The message each person was sent, by lowercased handle. */
export type Sent = Record<string, { channel: string; ts: string }>;
export type Pr = { url: string; repo: string; number: number; title: string; author: string };
export type Message = { text: string; blocks: unknown[]; metadata?: { event_type: string; event_payload: Record<string, string> } };

/** Slack message metadata naming the pull request a message is about. The server
 * (apps/slack) reads it to know which change a reply in the conversation is about. */
export const PR_EVENT = "vera_pr";
type Fetch = typeof fetch;

export const sentMarker = (sent: Sent, seal: Seal) => record("vera-slack", sent, seal);
export const readSent = (body: string, seal: Seal): Sent => readRecord<Sent>("vera-slack", body, seal) ?? {};

/** The comment with its record of Slack messages replaced, or added after the first line (Vera's marker). */
export function withSent(body: string, sent: Sent, seal: Seal): string {
  const SENT = pattern("vera-slack");
  if (!Object.keys(sent).length) return body.replace(new RegExp(`${SENT.source}\\n?`), "");
  if (SENT.test(body)) return body.replace(SENT, sentMarker(sent, seal));
  const i = body.indexOf("\n");
  return i < 0 ? `${body}\n${sentMarker(sent, seal)}` : `${body.slice(0, i)}\n${sentMarker(sent, seal)}${body.slice(i)}`;
}

const AS = { ask: "", "ask-lead": " (as lead)", suggest: " (possible owner)" } as const;
const ROLE = (role: string) => role.charAt(0).toUpperCase() + role.slice(1);
const RISK = { high: "High", medium: "Medium", low: "Low" } as const;
/** Model-written text in Slack's mrkdwn: &, < and > escaped (so it can't make links or mentions), on one line. */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\s*\n\s*/g, " ").trim();
const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
const section = (text: string) => ({ type: "section", text: { type: "mrkdwn", text: text.slice(0, 3000) } });
const context = (text: string) => ({ type: "context", elements: [{ type: "mrkdwn", text: text.slice(0, 3000) }] });

/** One person's message: the same block as in the comment, in Slack's layout. */
/** With Verify: every spot in the brief's order (a button names one by its place there),
 * and the answers in each spot's thread. */
export type VerifyExtra = { spots: Spot[]; status?: SpotStatus[] };

/** A spot to verify with its three answers (Nahuel's call, 25 Nov 2026). The buttons only
 * appear when the team's GitHub App is set up, since that's what posts the answers. */
function spotBlocks(x: Spot, who: string, pr: Pr, v: VerifyExtra, buttons: boolean): object[] {
  const i = v.spots.indexOf(x);
  const st = v.status?.[i];
  const h = who.replace(/^@/, "").toLowerCase();
  const at = x.lines.startsWith("L") ? x.lines : `L${x.lines}`;
  const link = x.threadUrl ?? x.url;
  const where = link ? `<${link}|\`${x.label}\` ${esc(at)}>` : `\`${x.label}\` ${esc(at)}`;
  const state = st?.verified.includes(h) ? "✓ verified" : st?.change.includes(h) ? "change asked" : null;
  const head = section(`*Verify ${i + 1} of ${v.spots.length}* · ${RISK[x.risk]} · ${where}${state ? ` · *${state}*` : ""}\n${esc(sentence(x.what))} ${esc(sentence(x.why))}`);
  if (!buttons || st?.verified.includes(h) || !x.thread) return [head];
  const value = JSON.stringify({ url: pr.url, spot: i });
  const button = (text: string, action_id: string, primary = false) => ({ type: "button", text: { type: "plain_text", text }, action_id, value, ...(primary ? { style: "primary" } : {}) });
  return [head, { type: "actions", elements: [button("Verified", SPOT_VERIFIED, true), button("Explain this", SPOT_EXPLAIN), button("Needs a change", SPOT_CHANGE), button("Not needed", SPOT_SKIP)] }];
}

/** A design thread, for the designer's message: its caption, link, page and whether it has an ok. */
export type DesignLink = { what: string; url: string; page: string; ok: boolean };

export function message(p: Person, pr: Pr, s: Signoff, extra: { summary?: string; ai?: string[]; why?: string; signOff?: boolean; verify?: VerifyExtra; walk?: { steps: number; verify: number; skim: number; cleared: number }; designs?: DesignLink[] }, u?: Understanding): Message {
  const roles = p.asks.map((a) => {
    const r = s.roles.find((x) => x.role === a.role);
    const someoneElse = r?.by && r.by.toLowerCase() !== p.who.toLowerCase();
    const state = r?.by ? `signed off${someoneElse ? ` by ${r.by}` : ""}${u && a.role === "engineer" ? ` · ${describe(u)}` : ""}` : "waiting";
    return `${r?.by ? "✓" : "○"} *${ROLE(a.role)}*${AS[a.action]} · ${state}${a.why ? ` · ${esc(a.why.replace(/\.$/, ""))}` : ""}`;
  });
  const v = extra.verify;
  const look = [
    ...(v ? p.spots.flatMap((x) => spotBlocks(x, p.who, pr, v, !!extra.signOff)) : []),
    ...(v ? [] : p.spots).map((x) => {
      const at = x.lines.startsWith("L") ? x.lines : `L${x.lines}`;
      const where = x.url ? `<${x.url}|\`${x.label}\` ${esc(at)}>` : `\`${x.label}\` ${esc(at)}`;
      return section(`*${RISK[x.risk]}* · ${where} · ${esc(sentence(x.what))}\n${esc(sentence(x.why))}`);
    }),
    ...(p.design ? [section(`*The design:* ${esc(sentence(p.design))}`), ...(extra.designs?.length
      ? [section(extra.designs.map((d) => `${d.ok ? "✓" : "○"} <${d.url}|${esc(d.what)}>${d.page ? ` · \`${esc(d.page)}\`` : ""}`).join("\n")), context("Reply ok in each design thread on GitHub. Screenshots come in each once the preview is ready.")]
      : [context("When the pull request has a preview, Vera adds before-and-after screenshots to its comment.")])] : []),
    ...(p.docs.length ? [section(`*The docs:* ${p.docs.slice(0, 5).map((f) => `\`${esc(f)}\``).join(", ")}${p.docs.length > 5 ? ` and ${p.docs.length - 5} more` : ""}`)] : []),
  ];
  const answered = !!s.roles.find((r) => r.role === "engineer")?.by;
  const questions = p.questions.length && !answered ? [
    { type: "divider" },
    section(`*Before you sign off*\n${p.questions.map((q, i) => `${i + 1}. ${esc(q)}`).join("\n")}`),
    context(`${extra.why ? `Asked because ${esc(extra.why)}. ` : ""}${extra.signOff
      ? "You answer them when you sign off: press Sign off below. A sentence or two each; Vera shows the result next to your sign-off and never blocks the merge."
      : "Answer on the pull request when you sign off, numbered: in your approval or under `/vera sign-off`."}`),
  ] : [];
  // The button stays while any of their roles is waiting; signing off again for a done role does nothing.
  const waiting = p.asks.some((a) => !s.roles.find((r) => r.role === a.role)?.by);
  const button = extra.signOff && waiting ? [{
    type: "actions",
    elements: [{ type: "button", style: "primary", text: { type: "plain_text", text: "Sign off" }, action_id: SIGN_OFF_ACTION, value: pr.url }],
  }] : [];
  const mine = p.asks.map((a) => ROLE(a.role)).join(", ");
  return {
    text: `Vera asks you to review ${pr.repo}#${pr.number} (${mine}): ${pr.title}`,
    metadata: { event_type: PR_EVENT, event_payload: { url: pr.url } },
    blocks: [
      { type: "header", text: { type: "plain_text", text: `Review: ${pr.title}`.slice(0, 150) } },
      section(`<${pr.url}|${pr.repo}#${pr.number}> by ${esc(pr.author)}${extra.summary ? `\n_${esc(extra.summary)}_` : ""}`),
      ...(extra.ai?.length ? [context(`*Likely AI-written:* ${esc(sentence(extra.ai.join(", ")))}`)] : []),
      section(roles.join("\n")),
      ...(look.length ? [{ type: "divider" }, section(v && p.spots.length ? "*Verify these spots*" : "*Where to look*"), ...look] : []),
      ...(extra.walk ? [context(`*The whole change in ${extra.walk.steps} ${extra.walk.steps === 1 ? "step" : "steps"}* (${[
        ...(extra.walk.verify ? [`${extra.walk.verify} to verify`] : []), ...(extra.walk.skim ? [`${extra.walk.skim} to skim`] : []), ...(extra.walk.cleared ? [`${extra.walk.cleared} cleared`] : []),
      ].join(", ")}): the walkthrough is in <${pr.url}|Vera's comment on the pull request>.`)] : []),
      ...(v && p.spots.length ? [context(extra.signOff
        ? "Verified when you've checked a spot, Explain this to ask Vera, Needs a change to tell the author. Each answer goes in the spot's thread on the pull request. Verified on all of yours signs you off as engineer."
        : "Answer each spot in its thread on the pull request: ok (or ✓) when you've checked it, a question for Vera, or a suggested change. ok on all of yours signs you off as engineer.")] : []),
      ...questions,
      ...button,
      context(`Vera reads and suggests: it never approves, blocks or changes the code. <${pr.url}|Open the pull request>`),
    ],
  };
}

const GONE: Message = { text: "You're no longer asked to review this change.", blocks: [section("You're no longer asked to review this change: a later push changed who Vera asks.")] };

async function slack(token: string, method: string, body: object, fetchImpl: Fetch): Promise<{ ok: boolean; error?: string; channel?: string; ts?: string }> {
  const res = await fetchImpl(`https://slack.com/api/${method}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  });
  return (await res.json()) as { ok: boolean; error?: string; channel?: string; ts?: string };
}

/** Sends each person with a Slack ID their message, or updates the one they
 * were sent before; people no longer asked are told so. Never throws: a
 * Slack failure is reported and the review goes on. Returns what was sent. */
// No link previews: every link in the message points at the same pull request, and Slack would
// add a GitHub card for each. An update also clears the cards a message got before this change.
const PLAIN = { unfurl_links: false, unfurl_media: false };
const NO_CARDS = { attachments: [] };

export async function sendAll(token: string, ids: Map<string, string>, everyone: Person[], render: (p: Person) => Message, prior: Sent, fetchImpl: Fetch = fetch): Promise<{ sent: Sent; problems: string[] }> {
  const sent: Sent = {};
  const problems: string[] = [];
  for (const p of everyone) {
    const key = p.who.toLowerCase();
    const was = prior[key];
    const id = ids.get(key);
    if (!was && !id) continue;
    try {
      const m = render(p);
      if (was) {
        const r = await slack(token, "chat.update", { channel: was.channel, ts: was.ts, ...m, ...NO_CARDS }, fetchImpl);
        if (r.ok) {
          sent[key] = was;
          continue;
        }
        if (r.error !== "message_not_found" || !id) {
          problems.push(`${p.who}: ${r.error}`);
          sent[key] = was;
          continue;
        }
      }
      const r = await slack(token, "chat.postMessage", { channel: id, ...m, ...PLAIN }, fetchImpl);
      if (r.ok && r.channel && r.ts) sent[key] = { channel: r.channel, ts: r.ts };
      else problems.push(`${p.who}: ${r.error}`);
    } catch (e) {
      problems.push(`${p.who}: ${(e as Error).message}`);
      if (was) sent[key] = was;
    }
  }
  for (const [key, was] of Object.entries(prior)) {
    if (everyone.some((p) => p.who.toLowerCase() === key)) continue;
    const r = await slack(token, "chat.update", { channel: was.channel, ts: was.ts, ...GONE, ...NO_CARDS }, fetchImpl).catch((e: Error) => ({ ok: false, error: e.message }));
    if (!r.ok) problems.push(`${key}: ${r.error}`);
  }
  return { sent, problems };
}

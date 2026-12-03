// Where things stand for one person, in words: their roles, their spots, and the design threads.
// Vera's comment (signoff.ts) and the Slack message (slack.ts) both say it, each in its own markup,
// so the two can't drift apart.

import type { Signoff } from "@vera/rules";
import type { DesignState } from "./design.ts";
import type { Spot } from "./people.ts";
import type { SpotStatus } from "./threads.ts";
import { describe, type Understanding } from "./understanding.ts";

const handle = (who: string) => who.replace(/^@/, "").toLowerCase();

/** A role of theirs: signed off (by whom, the result of the understanding check), or waiting. */
export function roleState(r: Signoff["roles"][number] | undefined, who: string, u?: Understanding): { done: boolean; text: string } {
  if (!r?.by) return { done: false, text: "waiting" };
  const someoneElse = r.by.toLowerCase() !== who.toLowerCase();
  const understood = u && r.role === "engineer" ? ` · ${describe(u)}` : "";
  return { done: true, text: `signed off${someoneElse ? ` by ${r.by}` : ""}${r.byAuthor ? " (author)" : ""}${understood}` };
}

/** A spot of theirs (Verify). `done`: nothing is left for them on it. `open`: nobody has answered
 * yet, so there's nothing to add to "to verify". `notes` go after it. */
export function spotState(p: Spot, who: string, st?: SpotStatus): { done: boolean; open: boolean; text: string; notes: string[] } {
  const h = handle(who);
  const notes = [...(p.added ? [`added by ${p.added.by}`] : []), ...(st?.asked ? ["a question in the thread"] : [])];
  if (p.cleared) return { done: true, open: false, text: `cleared by ${p.cleared.by}${p.cleared.over ? " over Vera's note" : ""}`, notes };
  if (st?.verified.includes(h)) return { done: true, open: false, text: "✓ verified", notes };
  if (st?.change.includes(h)) return { done: false, open: false, text: "change asked", notes };
  return { done: false, open: true, text: "to verify", notes };
}

/** A design thread: ok (by whom), waiting on someone's ok after a change, or not looked at yet. */
export function designState(st?: DesignState): { ok: boolean; text: string } {
  if (st?.ok) return { ok: true, text: `ok by @${st.ok.who.replace(/^@/, "")}` };
  if (st?.change) return { ok: false, text: `waiting on @${st.change.replace(/^@/, "")}'s ok` };
  return { ok: false, text: "to look at" };
}

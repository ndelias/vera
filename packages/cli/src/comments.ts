// Reading and rewriting comments on a pull request: who wrote one, Vera's own threads and
// the replies in them, and the parts of Vera's comments that sit between markers so a later
// run can redraw them.

import type { LineComment } from "@vera/tools/github";

export { handle } from "@vera/rules";

/** A GitHub App or another bot, Vera included. */
export const isBot = (who: string) => who.endsWith("[bot]");

/** The threads Vera started: first comments from a bot that carry `mark`. */
export const roots = (comments: LineComment[], mark: string) => comments.filter((c) => !c.replyTo && isBot(c.who) && c.body.includes(mark));

/** A thread's replies, oldest first. */
export const replies = (comments: LineComment[], thread: number | undefined) =>
  comments.filter((c) => c.replyTo === thread).sort((a, b) => a.at.localeCompare(b.at));

/** Parts of Vera's comments between `<!-- vera-NAME -->` and `<!-- /vera-NAME -->`: the main
 * comment's headline, walkthrough, screenshots, and sign-off block (markdown.ts, signoff.ts),
 * and a design thread's screenshots (design.ts). */
export type SectionName = "head" | "walk" | "screens" | "status" | "design-shots";
const open = (name: SectionName) => `<!-- vera-${name} -->`;
const close = (name: SectionName) => `<!-- /vera-${name} -->`;

export const section = (name: SectionName, content: string[]) => [open(name), ...content, close(name)];

/** Where a section starts and ends, markers included, or null when the comment doesn't have it. */
function find(body: string, name: SectionName): [number, number] | null {
  const a = body.indexOf(open(name)), b = body.indexOf(close(name));
  return a >= 0 && b > a ? [a, b + close(name).length] : null;
}

/** What a section holds now, or null when the comment doesn't have it. */
export function sectionOf(body: string, name: SectionName): string[] | null {
  const at = find(body, name);
  return at ? body.slice(at[0] + open(name).length, at[1] - close(name).length).split("\n").slice(1, -1) : null;
}

/** The comment with a section, markers included, replaced by `block`; null when it doesn't have it. */
export function replaceSection(body: string, name: SectionName, block: string): string | null {
  const at = find(body, name);
  return at ? body.slice(0, at[0]) + block + body.slice(at[1]) : null;
}

/** The comment with a section's content swapped; as it was when it doesn't have the section. */
export const withSection = (body: string, name: SectionName, content: string[]) => replaceSection(body, name, section(name, content).join("\n")) ?? body;

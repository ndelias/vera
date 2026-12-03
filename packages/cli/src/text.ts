// The words Vera's comment, its threads, and its Slack messages share, and how model-written
// text goes into each. Model text is escaped here and nowhere else, so there's one place to
// check that it can't open a <details>, hide a marker, break a table, or make a Slack link.

/** Trimmed, and ending in a full stop unless it already ends a sentence. */
export const sentence = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/** Model-written text in GitHub markdown: no HTML outside code spans, so it can't open a
 * <details> (inside backticks GitHub shows "<" as it is); no "<!--" anywhere, so it can't pass
 * for one of Vera's markers; one line, so it stays on its line. */
export const mdText = (s: string) => s.split(/(`[^`]*`)/).map((part, i) => (i % 2 ? part.replace(/<!--/g, "&lt;!--") : part.replace(/</g, "&lt;"))).join("").replace(/\s*\n\s*/g, " ");

/** The same in a table cell, where a pipe would end the cell. */
export const mdCell = (s: string) => mdText(s).replace(/\|/g, "\\|");

/** Model-written text in Slack's mrkdwn: &, < and > escaped (so it can't make links or mentions), on one line. */
export const slackText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\s*\n\s*/g, " ").trim();

/** A spot's lines as people read them: "12-20" becomes "L12-20". */
export const lineLabel = (lines: string) => (lines.startsWith("L") ? lines : `L${lines}`);

/** The first line number in "12-20" or "L12" (0 when there's none), for a link to the lines. */
export const startLine = (lines: string) => Number(/\d+/.exec(lines)?.[0] ?? 0);

export const RISK = { high: "High", medium: "Medium", low: "Low" } as const;

/** A role's name as a label: "engineer" becomes "Engineer". */
export const roleName = (role: string) => role.charAt(0).toUpperCase() + role.slice(1);

/** How someone was asked for a role, after its name. */
export const AS = { ask: "", "ask-lead": " (as lead)", suggest: " (possible owner)" } as const;

// Screenshots from the team's own tests (Nahuel's calls, 2 Dec 2026). Many
// teams' visual tests keep screenshots in the repo (Playwright's
// toHaveScreenshot, jest-image-snapshot, or their own), and a pull request
// that changes the look updates them. Vera shows those images before (the
// branch it merges into) and after (the pull request), linked straight from
// the repo: nothing is copied, no browser runs, and none of the team's code
// runs. They go in their own section of Vera's comment, grouped by page: one
// pair open per page (desktop and light first), the page's other versions
// folded, at most six pages open. Design threads point to it.

import type { Pull, PullFile } from "@vera/tools/github";

/** The folders visual-testing tools keep screenshots in by default. */
const FOLDERS = [/(^|\/)[^/]+-snapshots\//, /(^|\/)__image_snapshots__\//, /(^|\/)__screenshots__\//, /(^|\/)screenshots?\//, /(^|\/)screens\//];
const IMAGE = /\.(png|jpe?g|webp)$/i;
/** Parts of a file name that say which version of a page it is, not which page. */
const VARIANT = /^(\d{3,4}(px|w)?|w\d+|\d+x\d+|light|dark|desktop|mobile|phone|tablet|chromium|chrome|firefox|webkit|safari|linux|darwin|win32|windows|macos|retina|@?2x|actual|expected|snap|snapshot|\d)$/i;
export const OPEN_PAGES = 6;
const MAX_FILES = 60;

export type TestShot = { path: string; before: string | null; after: string | null; group: string; page: string; variant: string; rank: number };

/** Is this changed file a screenshot from the team's tests? */
export const isTestShot = (path: string, from: string[] = []) =>
  IMAGE.test(path) && (FOLDERS.some((f) => f.test(path)) || from.some((f) => path.startsWith(f)));

/** Which page a screenshot shows and which version of it, from its name. The preferred version
 * (desktop, light, chromium) ranks highest. */
export function pageOf(path: string): { group: string; page: string; variant: string; rank: number } {
  const slash = path.lastIndexOf("/");
  const folder = path.slice(0, slash + 1);
  const name = path.slice(slash + 1).replace(IMAGE, "");
  const parts = name.split(/[-_.]+/).filter(Boolean);
  const kept = parts.filter((p) => !VARIANT.test(p));
  const variant = parts.filter((p) => VARIANT.test(p)).join(" ");
  const page = kept.length ? kept.join("-") : name;
  const has = (re: RegExp) => parts.some((p) => re.test(p));
  const width = Math.max(0, ...parts.map((p) => Number(/^(\d{3,4})(px|w)?$/.exec(p)?.[1] ?? 0)));
  const rank = (has(/^dark$/i) ? 0 : 100) + (has(/^(mobile|phone)$/i) ? 0 : 50) + (has(/^(firefox|webkit|safari)$/i) ? 0 : 10) + width / 1000;
  return { group: `${folder}${page}`, page, variant, rank };
}

const raw = (repo: string, sha: string, path: string) => `https://github.com/${repo}/blob/${sha}/${path.split("/").map(encodeURIComponent).join("/")}?raw=true`;

/** The pull request's changed screenshots, each with links to its before and after. */
export function testShots(pull: Pick<Pull, "ref" | "files" | "headSha" | "baseSha" | "headRepo">, from: string[] = []): TestShot[] {
  if (!pull.baseSha) return [];
  const baseRepo = `${pull.ref.owner}/${pull.ref.repo}`;
  const headRepo = pull.headRepo ?? baseRepo;
  return pull.files.filter((f: PullFile) => isTestShot(f.path, from) || (!!f.previous && isTestShot(f.previous, from))).map((f) => ({
    path: f.path,
    before: f.status === "added" ? null : raw(baseRepo, pull.baseSha!, f.previous ?? f.path),
    after: f.status === "removed" ? null : raw(headRepo, pull.headSha, f.path),
    ...pageOf(f.path),
  }));
}

/** Text from file names, safe in a table cell, inside an HTML attribute, and as Markdown: no tags, no
 * links or emphasis, one line. */
/** Inside HTML (an alt text, a summary), where Markdown isn't read: escapes only, one line. */
const html = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/\|/g, "&#124;");
const safe = (s: string) => html(s).replace(/`/g, "'").replace(/([\\[\]()*_~!#])/g, "\\$1").replace(/&#124;/g, "\\|");
const img = (url: string | null, alt: string, missing: string) => (url ? `<a href="${url}"><img src="${url}" width="400" alt="${html(alt)}"></a>` : `_${missing}_`);
const pair = (s: TestShot, label: string) => [
  ...(label ? [label, ""] : []),
  "| Before | After |",
  "|:---:|:---:|",
  `| ${img(s.before, `${s.page} ${s.variant} before`.trim(), "New")} | ${img(s.after, `${s.page} ${s.variant} after`.trim(), "Removed")} |`,
  "",
];

/** The section in Vera's comment, or nothing when no screenshots changed. */
export function testShotsSection(shots: TestShot[], baseRef: string): string[] {
  if (!shots.length) return [];
  const shown = shots.slice(0, MAX_FILES);
  const groups = [...new Set(shown.map((s) => s.group))].map((g) => shown.filter((s) => s.group === g).sort((a, b) => b.rank - a.rank));
  const block = (g: TestShot[]) => {
    const [first, ...rest] = g as [TestShot, ...TestShot[]];
    const title = `**${safe(first.page)}**${first.variant ? ` · ${safe(first.variant)}` : ""}`;
    return [
      ...pair(first, title),
      ...(rest.length ? [`<details><summary>${rest.length} more of ${html(first.page)}</summary>`, "", ...rest.flatMap((s) => pair(s, `_${safe(s.variant || s.path.split("/").pop()!)}_`)), "</details>", ""] : []),
    ];
  };
  const pages = groups.length;
  const lines = [
    "###### FROM YOUR TESTS",
    "",
    `Screenshots your tests keep, before (on \`${safe(baseRef)}\`) and after (this pull request): ${shots.length} changed, across ${pages} ${pages === 1 ? "page" : "pages"}.`,
    "",
    ...groups.slice(0, OPEN_PAGES).flatMap(block),
  ];
  const more = groups.slice(OPEN_PAGES);
  if (more.length) lines.push(`<details><summary>${more.length} more ${more.length === 1 ? "page" : "pages"}: ${more.map((g) => html(g[0]!.page)).join(", ")}</summary>`, "", ...more.flatMap(block), "</details>", "");
  if (shots.length > MAX_FILES) lines.push(`> ${shots.length - MAX_FILES} more screenshots changed: see the pull request's files.`, "");
  return lines;
}

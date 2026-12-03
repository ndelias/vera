// Screenshots for design calls (Nahuel's calls, 1 Dec 2026). When Vera flags a
// design call and the pull request has a preview (Vercel, Netlify… report it
// to GitHub), Vera photographs each design change (up to three, design.ts) on
// its page, around its text, on the live site (before) and the preview
// (after), at desktop size, and at
// phone size too when the team asks for it, the change is for phones, or
// someone comments `/vera phone`. The images go on a branch of the team's own
// repo (vera-screens), into a section of Vera's comment, and each change's
// into its design thread.
//
// Chrome is driven by playwright-core, installed by the Action only (never in
// the npm package): VERA_PLAYWRIGHT points at it. Vera opens the pages in the
// browser like a visitor would; it never runs the pull request's code itself.

import Anthropic from "@anthropic-ai/sdk";
import { costUsd } from "@vera/core/pricing";
import { isPagePath, pagesRequest, parsePages, type Mark } from "@vera/agents/pages";
import type { Screens } from "@vera/rules";
import type { Deployed, Pull, SavedFile } from "@vera/tools/github";
import type { Design } from "./design.ts";
import { mdText } from "./text.ts";

export type Size = "desktop" | "phone";
export const SIZES: Record<Size, { width: number; height: number; scale: number; maxHeight: number }> = {
  desktop: { width: 1280, height: 800, scale: 1, maxHeight: 1600 },
  phone: { width: 390, height: 844, scale: 2, maxHeight: 1600 },
};
export const BRANCH = "vera-screens";
export const folderFor = (n: number) => `pr-${n}`;

/** One page at one size, on one side: an image, or why there isn't one. `focused`: taken around
 * the change's text (outlined), rather than the top of the page. */
export type Shot = { page: string; size: Size; side: "before" | "after"; png?: Buffer; note?: string; focused?: boolean;
  /** Which design change it shows (design.ts), when Vera has them. */
  change?: number };

/** Runs in the page: finds the first of the texts that's on screen (whole text first, then as a
 * word, then anywhere in a line), outlines the link, button or heading it's in, scrolls it into
 * view (so images near it load), and says where it is on the page. */
export function locate(texts: string[]): string {
  return `(() => {
  const want = ${JSON.stringify(texts).replace(/</g, "\\u003c")}.map((s) => s.normalize("NFC"));
  // The same letters however they're encoded ("é" as one character or two).
  const norm = (s) => s.normalize("NFC").replace(/\\s+/g, " ").trim();
  const esc = (s) => s.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&");
  const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && Number(cs.opacity) > 0; };
  const nodes = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) nodes.push(n);
  for (const t of want) {
    const tests = [(s) => s === t, (s) => new RegExp("(^|\\\\W)" + esc(t) + "(\\\\W|$)").test(s), (s) => s.toLowerCase().includes(t.toLowerCase())];
    for (const test of tests) for (const node of nodes) {
      const el = node.parentElement;
      if (!el || !test(norm(node.nodeValue || ""))) continue;
      const box = el.closest("a,button,label,h1,h2,h3,h4,h5,h6,li,td,th,summary") || el;
      if (!shown(box)) continue;
      box.scrollIntoView({ block: "center" });
      box.style.outline = "3px solid #E5484D"; box.style.outlineOffset = "4px";
      const r = box.getBoundingClientRect();
      return { y: r.top + scrollY, h: r.height };
    }
  }
  return null;
})()`;
}

/** A screen's height around the change, kept inside the page. */
export function around(at: { y: number; h: number }, screen: number, page: number): { y: number; height: number } {
  const height = Math.min(screen, page);
  const y = Math.max(0, Math.min(Math.round(at.y + at.h / 2 - height / 2), page - height));
  return { y, height };
}

/** What a page answered, and where it ended up, decides whether there's anything to show. */
export function noteFor(side: "before" | "after", asked: URL, landed: URL, status: number | null): string | null {
  if (landed.hostname === "vercel.com" || landed.hostname.endsWith(".vercel.com")) return `the ${side === "after" ? "preview" : "live site"} is locked by Vercel (add the bypass key, see SETUP.md)`;
  const loginish = (u: URL) => /(^|\/)(log-?in|sign-?in|auth|sso|session)(\/|$|\?)/i.test(u.pathname);
  if (status === 401 || status === 403 || (landed.host !== asked.host) || (loginish(landed) && !loginish(asked))) return "it needs a login";
  if (status === 404) return side === "before" ? "new page" : "not found on the preview";
  if (status !== null && status >= 400) return `the page answered ${status}`;
  return null;
}

/** File names on the screenshots branch: /settings/billing at desktop, after → settings-billing-desktop-after.png. */
export function fileName(s: { page: string; size: Size; side: string; change?: number }): string {
  const slug = s.page.replace(/[?#].*$/, "").split("/").filter(Boolean).join("-").replace(/[^A-Za-z0-9._-]/g, "_") || "home";
  return `${s.change !== undefined ? `${s.change + 1}-` : ""}${slug}-${s.size}-${s.side}.png`;
}

type Browser = { newContext(o: unknown): Promise<Context>; close(): Promise<void> };
type Context = { newPage(): Promise<Page>; close(): Promise<void>; addCookies(c: { name: string; value: string; url: string }[]): Promise<void> };
type Page = {
  goto(url: string, o: unknown): Promise<{ status(): number } | null>;
  waitForLoadState(state: string, o: unknown): Promise<void>;
  /** A browser-side expression, as text (this package doesn't build against the DOM). */
  evaluate<T>(expression: string): Promise<T>;
  waitForTimeout(ms: number): Promise<void>;
  url(): string;
  screenshot(o: unknown): Promise<Buffer>;
};

/** Chrome, through playwright-core. Null (with why) when it isn't installed, as outside the Action. */
export async function chrome(): Promise<{ browser: Browser } | { error: string }> {
  const spec = process.env.VERA_PLAYWRIGHT?.trim() || "playwright-core";
  let pw: { chromium: { launch(o: unknown): Promise<Browser> } };
  try {
    pw = await import(spec);
  } catch {
    return { error: "screenshots need playwright-core, which the GitHub Action installs" };
  }
  try {
    const path = process.env.VERA_CHROME?.trim();
    return { browser: await pw.chromium.launch(path ? { executablePath: path } : { channel: "chrome" }) };
  } catch (e) {
    return { error: `Chrome didn't start: ${(e as Error).message.split("\n")[0]}` };
  }
}

/** Vercel's bypass, as cookies for one deployment. Vera asks for them itself (Vercel answers the key,
 * sent with x-vercel-set-bypass-cookie, with a redirect that sets them) and never follows that
 * redirect; the browser then gets the cookies for that host alone. A browser never sends a host's
 * cookies anywhere else, so a page that redirects visitors elsewhere can't pass the key on. */
export async function bypassCookies(at: URL, bypass: string): Promise<{ name: string; value: string; url: string }[]> {
  const res = await fetch(at.href, { headers: { "x-vercel-protection-bypass": bypass, "x-vercel-set-bypass-cookie": "true" }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  await res.body?.cancel();
  return res.headers.getSetCookie().map((c) => /^\s*([^=;\s]+)=([^;]*)/.exec(c)).filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ name: m[1]!, value: m[2]!, url: at.origin }));
}

/** One page, as a visitor sees it once it has settled: loaded, fonts in, animations finished. The
 * Vercel bypass reaches only the deployment's own host, as cookies (bypassCookies): the preview's,
 * or the live one's (the address GitHub gets for production is Vercel's, which it locks too). */
export async function shoot(browser: Browser, base: string, page: string, size: Size, side: "before" | "after", bypass?: string, find: string[] = []): Promise<Shot> {
  const s = SIZES[size];
  const asked = new URL(page, base);
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.scale, isMobile: size === "phone", hasTouch: size === "phone", reducedMotion: "reduce", colorScheme: "light" });
  try {
    if (bypass) {
      const cookies = await bypassCookies(asked, bypass).catch(() => []);
      if (cookies.length) await ctx.addCookies(cookies);
    }
    const p = await ctx.newPage();
    const res = await p.goto(asked.href, { waitUntil: "load", timeout: 20_000 });
    const note = noteFor(side, asked, new URL(p.url()), res?.status() ?? null);
    if (note) return { page, size, side, note };
    await p.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    await p.evaluate("document.fonts.ready.then(() => true)");
    // Around the change when its text is on the page; the top of the page otherwise.
    const at = find.length ? await p.evaluate<{ y: number; h: number } | null>(locate(find)) : null;
    if (at) await p.waitForTimeout(500); // images near it, loading lazily now that it's in view
    const height = Math.max(await p.evaluate<number>("document.documentElement.scrollHeight"), s.height);
    const clip = at ? around(at, s.height, height) : { y: 0, height: Math.min(height, s.maxHeight) };
    const png = await p.screenshot({ fullPage: true, animations: "disabled", caret: "hide", clip: { x: 0, y: clip.y, width: s.width, height: clip.height } });
    return { page, size, side, png, ...(at ? { focused: true } : {}) };
  } catch (e) {
    return { page, size, side, note: `it didn't load (${(e as Error).message.split("\n")[0]!.slice(0, 80)})` };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/** The sizes to photograph: the team's setting, plus phone when the change is for phones or someone asked. */
export function sizesFor(config: Screens, phoneChange: boolean, phoneAsked: boolean): Size[] {
  if (config.sizes === "phone") return ["phone"];
  if (config.sizes === "both" || phoneChange || phoneAsked) return ["desktop", "phone"];
  return ["desktop"];
}

const cellFor = (s: Shot | undefined, url: (name: string) => string, alt: string) =>
  s?.png ? `<a href="${url(fileName(s))}"><img src="${url(fileName(s))}" width="400" alt="${alt}"></a>` : `_${s?.note === "new page" ? "New page" : s?.note ? "No screenshot" : "—"}_`;

/** Shots belong together by design change when there are changes, by page otherwise. */
const groupOf = (s: Shot) => (s.change !== undefined ? `c${s.change}` : `p${s.page}`);
const nameOf = (s: Shot, captions: string[]) => (s.change !== undefined && captions[s.change] ? `${s.change + 1}. ${mdText(captions[s.change]!)} · \`${s.page}\`` : `\`${s.page}\``);

/** Before and after for each group, desktop first, phone folded away when there's both; then a line
 * for each one that couldn't be photographed, and one for shots that are the top of the page. */
function tables(shots: Shot[], url: (name: string) => string, sizes: Size[], looked: boolean, captions: string[], titled: boolean): string[] {
  const groups = [...new Set(shots.map(groupOf))];
  const lines: string[] = [];
  const table = (size: Size) => groups.flatMap((g) => {
    const get = (side: "before" | "after") => shots.find((s) => groupOf(s) === g && s.size === size && s.side === side);
    const after = get("after");
    if (!after?.png) return [];
    return [...(titled ? [`**${nameOf(after, captions)}**`, ""] : []), `| Before | After |`, `|:---:|:---:|`, `| ${cellFor(get("before"), url, `${after.page} before, ${size}`)} | ${cellFor(after, url, `${after.page} after, ${size}`)} |`, ""];
  });
  const [first, ...rest] = sizes;
  lines.push(...table(first!));
  for (const size of rest) {
    const t = table(size);
    if (t.length) lines.push(`<details><summary>${size === "phone" ? "Phone" : "Desktop"}</summary>`, "", ...t, "</details>", "");
  }
  // Each group with no "after" image, once, with why.
  const missed = groups.map((g) => shots.find((s) => groupOf(s) === g && s.side === "after" && !s.png)).filter((s): s is Shot => !!s);
  for (const m of missed) lines.push(`> Couldn't photograph \`${m.page}\`: ${m.note}.`);
  if (missed.length) lines.push("");
  // Where the change's text wasn't found: the top of the page instead, said so.
  const top = looked ? [...new Set(shots.filter((s) => s.side === "after" && s.png && !s.focused).map((s) => `\`${s.page}\`${sizes.length > 1 ? ` (${s.size})` : ""}`))] : [];
  if (top.length) lines.push(`> Vera couldn't find the change's text on ${top.join(", ")}, so ${top.length === 1 ? "that shot is" : "those shots are"} the top of the page.`, "");
  return lines;
}

/** The section in Vera's comment: before and after for each design change (or page), and a line for
 * each one that couldn't be photographed. `captions`: the design changes' captions, by index. */
export function screensSection(shots: Shot[], url: (name: string) => string, sha: string, live: boolean, sizes: Size[], looked = false, captions: string[] = []): string[] {
  // Nothing taken for one reason (a locked preview, say): that reason, once.
  const reasons = [...new Set(shots.map((s) => s.note))];
  if (!shots.some((s) => s.png) && reasons.length === 1 && reasons[0]) return ["###### SCREENSHOTS", "", `> No screenshots of this pull request's preview: ${reasons[0]}.`, ""];
  const outlined = shots.some((s) => s.focused && s.side === "after") ? " The change is outlined in red." : "";
  const lines = ["###### SCREENSHOTS", "", `Before (the live site) and after (this pull request's preview of \`${sha.slice(0, 7)}\`), for the design call.${outlined}${live ? "" : " No live site was found, so there's no before."}`, ""];
  lines.push(...tables(shots, url, sizes, looked, captions, true));
  if (!sizes.includes("phone")) lines.push("<sub>Comment `/vera phone` for phone screenshots too.</sub>");
  return lines;
}

/** What one design thread shows: that change's before and after, or why there are none. */
export function threadShots(shots: Shot[], url: (name: string) => string, sha: string, live: boolean, sizes: Size[], looked: boolean): string[] {
  if (!shots.some((s) => s.png)) {
    const why = shots.find((s) => s.note)?.note;
    return [`_No screenshots of the preview of \`${sha.slice(0, 7)}\`${why ? `: ${why}` : ""}._`];
  }
  const outlined = shots.some((s) => s.focused && s.side === "after") ? " The change is outlined in red." : "";
  return [`Before (the live site) and after (the preview of \`${sha.slice(0, 7)}\`).${outlined}${live ? "" : " No live site was found, so there's no before."}`, "", ...tables(shots, url, sizes, looked, [], false)].filter((l, i, a) => !(l === "" && i === a.length - 1));
}

export type Run = {
  pull: Pull;
  design: string;
  /** The design changes Vera keeps (design.ts): each is photographed on its page, around its text.
   * Without them (a review from before v0.12, or the pick gave no answer), the pages are picked here. */
  designs?: Design[];
  /** The pages step said the change is for phones. */
  phone?: boolean;
  preview: Deployed;
  live: Deployed | null;
  config: Screens;
  phoneAsked: boolean;
  apiKey: string;
  model: string;
  bypass?: string;
  /** Saves the images (on the screenshots branch) and gives the link for each file name. */
  save: (files: SavedFile[]) => Promise<(name: string) => string>;
  log: (line: string) => void;
};

/** The comment's section, and each design thread's pictures, by the thread they were taken for. */
export type Taken = { section: string[]; threads: { thread: number; shots: string[] }[] };

/** Photographs the design changes (picking pages first when there are none), saves the images and
 * returns the comment's section and each thread's pictures. */
export async function designScreens(run: Run): Promise<Taken | null> {
  const { pull } = run;
  if (run.designs?.length && !run.designs.some((d) => d.page)) {
    run.log("No screenshots: none of the design changes is on a page of the app.");
    return null;
  }
  // Chrome first, so a run that can't take screenshots doesn't pay for picking pages.
  const c = await chrome();
  if ("error" in c) {
    run.log(`No screenshots: ${c.error}.`);
    return null;
  }
  const shots: Shot[] = [];
  let sizes: Size[];
  let looked = false;
  const designs = run.designs ?? [];
  try {
    // What to photograph: each design change on its page, around its text. Without them, the pages
    // step runs here, as in v0.11; pages named in .vera.yml win.
    let units: { page: string; find: Mark[]; change?: number }[];
    let phoneChange = run.phone ?? false;
    if (designs.length) {
      // Changes that aren't on a page of the app (page "") have nothing to photograph.
      units = designs.flatMap((d, i) => (d.page ? [{ page: d.page, find: d.now ? [{ now: d.now, was: d.was }] : [], change: i }] : []));
    } else {
      const files = pull.files.map((f) => ({ path: f.path, patch: f.patch ?? "" }));
      const teamPages = run.config.pages.filter(isPagePath);
      const params = pagesRequest(run.model, { title: pull.title, design: run.design, files, ...(teamPages.length ? { teamPages } : {}) });
      const m = await new Anthropic({ apiKey: run.apiKey }).messages.create(params);
      const u = m.usage;
      run.log(`Pages picked for $${costUsd(params.model, { inputTokens: u.input_tokens, outputTokens: u.output_tokens, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0 }).toFixed(4)}.`);
      const picked = parsePages(m, files.map((f) => f.path), 0, teamPages);
      const pages = teamPages.length ? teamPages : picked?.pages ?? ["/"];
      phoneChange = picked?.phone ?? false;
      units = pages.map((page) => ({ page, find: picked?.find ?? [] }));
    }
    looked = units.some((u) => u.find.length);
    sizes = sizesFor(run.config, phoneChange, run.phoneAsked);
    // About two and a half minutes in all, so a slow preview can't hold up the workflow.
    const until = Date.now() + 150_000;
    for (const unit of units) for (const size of sizes) {
      const { page } = unit;
      const tag = unit.change !== undefined ? { change: unit.change } : {};
      if (Date.now() > until) {
        shots.push({ page, size, side: "after", note: "it ran out of time", ...tag });
        continue;
      }
      // A locked preview is locked for every page: no use trying the rest.
      const locked = shots.find((s) => s.note?.includes("locked by Vercel"));
      const after: Shot = locked ? { page, size, side: "after", note: locked.note!, ...tag }
        : { ...(await shoot(c.browser, run.preview.url, page, size, "after", run.bypass, unit.find.map((m) => m.now))), ...tag };
      shots.push(after);
      // No "before" when there's nothing to compare it with. It's taken around the change only when
      // the "after" is, so the two show the same part of the page: text found only on the live site
      // may be something else that reads the same.
      const near = after.focused ? [...unit.find.map((m) => m.was), ...unit.find.map((m) => m.now)] : [];
      if (after.png && run.live) shots.push({ ...(await shoot(c.browser, run.live.url, page, size, "before", run.bypass, near)), ...tag });
    }
  } finally {
    await c.browser.close().catch(() => {});
  }
  run.log(`Screenshots: ${shots.filter((s) => s.png).length} taken, ${shots.filter((s) => !s.png).map((s) => `${s.page} ${s.size} ${s.side}: ${s.note}`).join("; ") || "none missed"}.`);
  const files = shots.filter((s) => s.png).map((s) => ({ name: fileName(s), data: s.png! }));
  const url = files.length ? await run.save(files) : () => "";
  const live = !!run.live;
  return {
    section: screensSection(shots, url, pull.headSha, live, sizes, looked, designs.map((d) => d.what)),
    threads: designs.flatMap((d, i) => (d.thread && d.page ? [{ thread: d.thread, shots: threadShots(shots.filter((s) => s.change === i), url, pull.headSha, live, sizes, looked) }] : [])),
  };
}

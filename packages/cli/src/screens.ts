// Screenshots for design calls (Nahuel's calls, 1 Dec 2026). When Vera flags a
// design call and the pull request has a preview (Vercel, Netlify… report it
// to GitHub), Vera photographs up to three pages the change shows up on, on
// the live site (before) and the preview (after), at desktop size, and at
// phone size too when the team asks for it, the change is for phones, or
// someone comments `/vera phone`. The images go on a branch of the team's own
// repo (vera-screens) and into a section of Vera's comment.
//
// Chrome is driven by playwright-core, installed by the Action only (never in
// the npm package): VERA_PLAYWRIGHT points at it. Vera opens the pages in the
// browser like a visitor would; it never runs the pull request's code itself.

import Anthropic from "@anthropic-ai/sdk";
import { costUsd } from "@vera/core/pricing";
import { isPagePath, pagesRequest, parsePages } from "@vera/agents/pages";
import type { Screens } from "@vera/rules";
import type { Deployed, Pull, SavedFile } from "@vera/tools/github";

export type Size = "desktop" | "phone";
export const SIZES: Record<Size, { width: number; height: number; scale: number; maxHeight: number }> = {
  desktop: { width: 1280, height: 800, scale: 1, maxHeight: 1600 },
  phone: { width: 390, height: 844, scale: 2, maxHeight: 1600 },
};
export const BRANCH = "vera-screens";
export const folderFor = (n: number) => `pr-${n}`;

/** One page at one size, on one side: an image, or why there isn't one. */
export type Shot = { page: string; size: Size; side: "before" | "after"; png?: Buffer; note?: string };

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
export function fileName(s: { page: string; size: Size; side: string }): string {
  const slug = s.page.replace(/[?#].*$/, "").split("/").filter(Boolean).join("-").replace(/[^A-Za-z0-9._-]/g, "_") || "home";
  return `${slug}-${s.size}-${s.side}.png`;
}

type Browser = { newContext(o: unknown): Promise<Context>; close(): Promise<void> };
type Context = { newPage(): Promise<Page>; close(): Promise<void> };
type Route = { request(): { url(): string; headers(): Record<string, string> }; continue(o?: unknown): Promise<void> };
type Page = {
  route(match: string, handler: (r: Route) => unknown): Promise<void>;
  goto(url: string, o: unknown): Promise<{ status(): number } | null>;
  waitForLoadState(state: string, o: unknown): Promise<void>;
  /** A browser-side expression, as text (this package doesn't build against the DOM). */
  evaluate<T>(expression: string): Promise<T>;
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

/** One page, as a visitor sees it once it has settled: loaded, fonts in, animations finished. The
 * Vercel bypass key goes only to the deployment's own host (the preview's, or the live one's: the
 * address GitHub gets for production is Vercel's, which it locks too), never to anything else the
 * page loads. */
export async function shoot(browser: Browser, base: string, page: string, size: Size, side: "before" | "after", bypass?: string): Promise<Shot> {
  const s = SIZES[size];
  const asked = new URL(page, base);
  const ctx = await browser.newContext({ viewport: { width: s.width, height: s.height }, deviceScaleFactor: s.scale, isMobile: size === "phone", hasTouch: size === "phone", reducedMotion: "reduce", colorScheme: "light" });
  try {
    const p = await ctx.newPage();
    if (bypass) {
      await p.route("**/*", (r) => {
        const u = new URL(r.request().url());
        return u.host === asked.host ? r.continue({ headers: { ...r.request().headers(), "x-vercel-protection-bypass": bypass } }) : r.continue();
      });
    }
    const res = await p.goto(asked.href, { waitUntil: "load", timeout: 20_000 });
    const note = noteFor(side, asked, new URL(p.url()), res?.status() ?? null);
    if (note) return { page, size, side, note };
    await p.waitForLoadState("networkidle", { timeout: 8_000 }).catch(() => {});
    await p.evaluate("document.fonts.ready.then(() => true)");
    const height = await p.evaluate<number>("document.documentElement.scrollHeight");
    const png = await p.screenshot({ fullPage: true, animations: "disabled", caret: "hide", clip: { x: 0, y: 0, width: s.width, height: Math.min(Math.max(height, s.height), s.maxHeight) } });
    return { page, size, side, png };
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

/** The section in Vera's comment: before and after for each page, desktop first, phone folded away
 * when there's both, and a line for each page that couldn't be photographed. */
export function screensSection(shots: Shot[], url: (name: string) => string, sha: string, live: boolean, sizes: Size[]): string[] {
  const pages = [...new Set(shots.map((s) => s.page))];
  // Nothing taken for one reason (a locked preview, say): that reason, once.
  const reasons = [...new Set(shots.map((s) => s.note))];
  if (!shots.some((s) => s.png) && reasons.length === 1 && reasons[0]) return ["###### SCREENSHOTS", "", `> No screenshots of this pull request's preview: ${reasons[0]}.`, ""];
  const table = (size: Size) => pages.flatMap((page) => {
    const get = (side: "before" | "after") => shots.find((s) => s.page === page && s.size === size && s.side === side);
    const after = get("after");
    if (!after?.png) return [];
    return [`**\`${page}\`**`, "", `| Before | After |`, `|:---:|:---:|`, `| ${cellFor(get("before"), url, `${page} before, ${size}`)} | ${cellFor(after, url, `${page} after, ${size}`)} |`, ""];
  });
  const lines = ["###### SCREENSHOTS", "", `Before (the live site) and after (this pull request's preview of \`${sha.slice(0, 7)}\`), for the design call.${live ? "" : " No live site was found, so there's no before."}`, ""];
  const [first, ...rest] = sizes;
  lines.push(...table(first!));
  for (const size of rest) {
    const t = table(size);
    if (t.length) lines.push(`<details><summary>${size === "phone" ? "Phone" : "Desktop"}</summary>`, "", ...t, "</details>", "");
  }
  // Each page that has no "after" image, once, with why.
  const missed = pages.map((page) => shots.find((s) => s.page === page && s.side === "after" && !s.png)).filter((s): s is Shot => !!s);
  const said = new Set<string>();
  for (const m of missed) if (!said.has(m.page)) (said.add(m.page), lines.push(`> Couldn't photograph \`${m.page}\`: ${m.note}.`));
  if (missed.length) lines.push("");
  if (!sizes.includes("phone")) lines.push("<sub>Comment `/vera phone` for phone screenshots too.</sub>");
  return lines;
}

export type Run = {
  pull: Pull;
  design: string;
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

/** Picks the pages, photographs them, saves the images and returns the comment's section. */
export async function designScreens(run: Run): Promise<string[] | null> {
  const { pull } = run;
  // Chrome first, so a run that can't take screenshots doesn't pay for picking pages.
  const c = await chrome();
  if ("error" in c) {
    run.log(`No screenshots: ${c.error}.`);
    return null;
  }
  const shots: Shot[] = [];
  let sizes: Size[];
  try {
    let pages = run.config.pages.filter(isPagePath);
    let phoneChange = false;
    if (!pages.length) {
      const params = pagesRequest(run.model, { title: pull.title, design: run.design, files: pull.files.map((f) => ({ path: f.path, patch: f.patch ?? "" })) });
      const m = await new Anthropic({ apiKey: run.apiKey }).messages.create(params);
      const u = m.usage;
      run.log(`Pages picked for $${costUsd(params.model, { inputTokens: u.input_tokens, outputTokens: u.output_tokens, cacheReadTokens: u.cache_read_input_tokens ?? 0, cacheWriteTokens: u.cache_creation_input_tokens ?? 0 }).toFixed(4)}.`);
      const picked = parsePages(m);
      pages = picked?.pages ?? ["/"];
      phoneChange = picked?.phone ?? false;
    }
    sizes = sizesFor(run.config, phoneChange, run.phoneAsked);
    // About two and a half minutes in all, so a slow preview can't hold up the workflow.
    const until = Date.now() + 150_000;
    for (const page of pages) for (const size of sizes) {
      if (Date.now() > until) {
        shots.push({ page, size, side: "after", note: "it ran out of time" });
        continue;
      }
      // A locked preview is locked for every page: no use trying the rest.
      const locked = shots.find((s) => s.note?.includes("locked by Vercel"));
      const after = locked ? { ...locked, page, size } : await shoot(c.browser, run.preview.url, page, size, "after", run.bypass);
      shots.push(after);
      // No "before" when there's nothing to compare it with.
      if (after.png && run.live) shots.push(await shoot(c.browser, run.live.url, page, size, "before", run.bypass));
    }
  } finally {
    await c.browser.close().catch(() => {});
  }
  run.log(`Screenshots: ${shots.filter((s) => s.png).length} taken, ${shots.filter((s) => !s.png).map((s) => `${s.page} ${s.size} ${s.side}: ${s.note}`).join("; ") || "none missed"}.`);
  const files = shots.filter((s) => s.png).map((s) => ({ name: fileName(s), data: s.png! }));
  const url = files.length ? await run.save(files) : () => "";
  return screensSection(shots, url, pull.headSha, !!run.live, sizes);
}

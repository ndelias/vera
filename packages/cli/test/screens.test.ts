import { test } from "node:test";
import assert from "node:assert/strict";
import { around, bypassCookies, fileName, locate, noteFor, screensSection, sizesFor, threadShots, type Shot } from "../src/screens.ts";
import { createServer } from "node:http";
import { section, sectionOf, withSection } from "../src/markdown.ts";
import { ConfigError, screensConfig } from "@vera/rules";
import { isPagePath, numbered, parsePages } from "@vera/agents/pages";
import type Anthropic from "@anthropic-ai/sdk";

const png = Buffer.from("png");
const url = (name: string) => `https://github.com/o/r/blob/abc/pr-7/${name}?raw=true`;

test("a page that lands somewhere else, or on a login, has no screenshot, and says why", () => {
  const preview = new URL("https://app-git-x.vercel.app/settings");
  assert.equal(noteFor("after", preview, preview, 200), null);
  assert.match(noteFor("after", preview, new URL("https://vercel.com/login?next=x"), 200)!, /locked by Vercel/);
  assert.equal(noteFor("after", preview, new URL("https://app-git-x.vercel.app/login?next=/settings"), 200), "it needs a login");
  assert.equal(noteFor("after", preview, new URL("https://accounts.example.com/"), 200), "it needs a login");
  assert.equal(noteFor("after", preview, preview, 401), "it needs a login");
  assert.equal(noteFor("before", preview, preview, 404), "new page");
  assert.equal(noteFor("after", preview, preview, 404), "not found on the preview");
  assert.equal(noteFor("after", preview, preview, 500), "the page answered 500");
  // A login page that was asked for is photographed like any other.
  const login = new URL("https://app.example.com/login");
  assert.equal(noteFor("after", login, login, 200), null);
});

test("file names come from the page, size and side", () => {
  assert.equal(fileName({ page: "/", size: "desktop", side: "after" }), "home-desktop-after.png");
  assert.equal(fileName({ page: "/settings/billing?tab=2", size: "phone", side: "before" }), "settings-billing-phone-before.png");
});

test("desktop by default; phone too when the team, the change or a comment asks", () => {
  const d = { sizes: "desktop" as const, pages: [], from: [] };
  assert.deepEqual(sizesFor(d, false, false), ["desktop"]);
  assert.deepEqual(sizesFor(d, true, false), ["desktop", "phone"]);
  assert.deepEqual(sizesFor(d, false, true), ["desktop", "phone"]);
  assert.deepEqual(sizesFor({ sizes: "phone", pages: [], from: [] }, false, false), ["phone"]);
  assert.deepEqual(sizesFor({ sizes: "both", pages: [], from: [] }, false, false), ["desktop", "phone"]);
});

test("the section shows before and after, folds phone away, and names pages it couldn't photograph", () => {
  const shots: Shot[] = [
    { page: "/pricing", size: "desktop", side: "after", png },
    { page: "/pricing", size: "desktop", side: "before", png },
    { page: "/new", size: "desktop", side: "after", png },
    { page: "/new", size: "desktop", side: "before", note: "new page" },
    { page: "/settings", size: "desktop", side: "after", note: "it needs a login" },
    { page: "/pricing", size: "phone", side: "after", png },
    { page: "/pricing", size: "phone", side: "before", png },
  ];
  const text = screensSection(shots, url, "abcdef1234", true, ["desktop", "phone"]).join("\n");
  assert.match(text, /###### SCREENSHOTS/);
  assert.match(text, /preview of `abcdef1`/);
  assert.match(text, /pricing-desktop-before\.png\?raw=true".*pricing-desktop-after\.png/);
  assert.match(text, /_New page_ \| <a href=".*new-desktop-after\.png/);
  assert.match(text, /<details><summary>Phone<\/summary>[\s\S]*pricing-phone-after\.png[\s\S]*<\/details>/);
  assert.match(text, /> Couldn't photograph `\/settings`: it needs a login\./);
  assert.doesNotMatch(text, /settings-desktop/);
  assert.doesNotMatch(text, /\/vera phone/); // phone is already on
  const desktopOnly = screensSection(shots.filter((s) => s.size === "desktop"), url, "abcdef1234", false, ["desktop"]).join("\n");
  assert.match(desktopOnly, /No live site was found/);
  assert.match(desktopOnly, /Comment `\/vera phone`/);
});

test("when nothing could be photographed for one reason, the section says it once", () => {
  const locked = "the preview is locked by Vercel (add the bypass key, see SETUP.md)";
  const shots: Shot[] = [{ page: "/", size: "desktop", side: "after", note: locked }, { page: "/a", size: "desktop", side: "after", note: locked }];
  assert.deepEqual(screensSection(shots, url, "abcdef1", true, ["desktop"]), ["###### SCREENSHOTS", "", `> No screenshots of this pull request's preview: ${locked}.`, ""]);
});

test("the screenshots section is kept between its markers, and swapped in place", () => {
  const body = ["top", ...section("screens", []), "bottom"].join("\n");
  assert.deepEqual(sectionOf(body, "screens"), []);
  const filled = withSection(body, "screens", ["###### SCREENSHOTS", "", "x"]);
  assert.deepEqual(sectionOf(filled, "screens"), ["###### SCREENSHOTS", "", "x"]);
  assert.ok(filled.startsWith("top\n") && filled.endsWith("\nbottom"));
  assert.equal(sectionOf("no markers", "screens"), null);
  assert.equal(withSection("no markers", "screens", ["x"]), "no markers");
});

test(".vera.yml can set the sizes and name the pages", () => {
  assert.deepEqual(screensConfig(null), { sizes: "desktop", pages: [], from: [] });
  assert.deepEqual(screensConfig("lead: '@a'\n"), { sizes: "desktop", pages: [], from: [] });
  assert.deepEqual(screensConfig("screens: both\npages: [/pricing, /, /a, /b]\n"), { sizes: "both", pages: ["/pricing", "/", "/a"], from: [] });
  assert.throws(() => screensConfig("screens: tablet\n"), ConfigError);
  assert.deepEqual(screensConfig("screenshots-from: [tests/visual, e2e/shots/]\n").from, ["tests/visual/", "e2e/shots/"]);
  assert.throws(() => screensConfig("screenshots-from: [../elsewhere]\n"), ConfigError);
  assert.throws(() => screensConfig("screenshots-from: [/abs]\n"), ConfigError);
  assert.throws(() => screensConfig("pages: [pricing]\n"), ConfigError);
  assert.throws(() => screensConfig("pages: ['/a`b']\n"), ConfigError);
});

const message = (text: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] }) as unknown as Anthropic.Message;

test("the design changes keep to the changed files, line numbers and safe paths, three at most", () => {
  const files = ["src/pages/pricing.astro", "src/ui/Nav.tsx"];
  const c = (o: Record<string, unknown>) => ({ what: "New heading", file: files[0], lines: "12", page: "/pricing", now: "Plans", was: "Pricing", keep: -1, ...o });
  const out = parsePages(message(JSON.stringify({ phone: true, changes: [
    c({}),
    c({ file: "elsewhere.ts" }), // not in this pull request
    c({ lines: "twelve" }),
    c({ page: "https://evil.com", lines: "L4 – 6", now: " CV\n", was: "" }),
    c({ page: "/../etc", now: "x".repeat(81) }),
    c({ what: "A fourth" }),
  ] })), files, 1);
  assert.deepEqual(out, {
    pages: ["/pricing", "/"], phone: true,
    find: [{ now: "Plans", was: "Pricing" }, { now: "CV", was: "CV" }],
    changes: [
      { what: "New heading", file: files[0], lines: "12", page: "/pricing", now: "Plans", was: "Pricing" },
      { what: "New heading", file: files[0], lines: "4-6", page: "/", now: "CV", was: "CV" },
      { what: "New heading", file: files[0], lines: "12", page: "/", now: "", was: "" },
    ],
  });
  // keep points at an earlier change, once; the team's pages are the only pages.
  const kept = parsePages(message(JSON.stringify({ phone: false, changes: [c({ keep: 0 }), c({ keep: 0 }), c({ keep: 5 })] })), files, 1, ["/a", "/b"])!;
  assert.deepEqual(kept.changes.map((x) => [x.keep, x.page]), [[0, "/a"], [undefined, "/a"], [undefined, "/a"]]);
  assert.deepEqual(parsePages(message(JSON.stringify({ phone: false, changes: [] })), files)!.pages, ["/"]);
  // A change that isn't on a page of the app keeps no page, and leaves the pages to photograph.
  const off = parsePages(message(JSON.stringify({ phone: false, changes: [c({ page: "" }), c({ page: "/pricing" })] })), files, 0, ["/a"])!;
  assert.deepEqual(off.changes.map((x) => x.page), ["", "/a"]);
  assert.deepEqual(off.pages, ["/a"]);
  assert.equal(parsePages(message("not json"), files), null);
  assert.ok(isPagePath("/settings/billing?tab=2"));
  assert.ok(!isPagePath("/<img>"));
});

test("the diff the pages step reads numbers each line of the new file", () => {
  assert.equal(numbered("@@ -10,3 +20,4 @@ x\n a\n-b\n+c\n+d"), "@@ -10,3 +20,4 @@ x\n  20  a\n     -b\n  21 +c\n  22 +d");
});

test("the shot is a screen's height around the change, kept inside the page", () => {
  assert.deepEqual(around({ y: 5000, h: 20 }, 844, 9000), { y: 4588, height: 844 });
  assert.deepEqual(around({ y: 10, h: 20 }, 800, 3000), { y: 0, height: 800 });
  assert.deepEqual(around({ y: 2950, h: 20 }, 800, 3000), { y: 2200, height: 800 });
  assert.deepEqual(around({ y: 100, h: 20 }, 800, 500), { y: 0, height: 500 });
});

test("the text to find goes into the page's script as data, not code", () => {
  const src = locate(["CV", "</script><b>", "a\"); alert(1); (\""]);
  assert.doesNotThrow(() => new Function(`return ${src}`));
  assert.ok(!src.includes("</script>"));
});

test("a shot that couldn't find the change's text says so; outlined ones say they are", () => {
  const shots: Shot[] = [
    { page: "/", size: "desktop", side: "after", png, focused: true },
    { page: "/", size: "desktop", side: "before", png, focused: true },
    { page: "/", size: "phone", side: "after", png },
  ];
  const text = screensSection(shots, url, "abcdef1", true, ["desktop", "phone"], true).join("\n");
  assert.match(text, /The change is outlined in red\./);
  assert.match(text, /couldn't find the change's text on `\/` \(phone\), so that shot is the top of the page/);
  assert.doesNotMatch(screensSection(shots, url, "abcdef1", true, ["desktop", "phone"], false).join("\n"), /couldn't find/);
});

test("the Vercel bypass becomes cookies for that one host, and its redirect isn't followed", async () => {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    seen.push(`${req.url} ${req.headers["x-vercel-protection-bypass"]} ${req.headers["x-vercel-set-bypass-cookie"]}`);
    res.writeHead(307, { Location: "https://elsewhere.example/", "Set-Cookie": "_vercel_jwt=abc.def; Path=/; HttpOnly" });
    res.end();
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const port = (server.address() as { port: number }).port;
  try {
    const cookies = await bypassCookies(new URL(`http://127.0.0.1:${port}/pricing`), "KEY");
    assert.deepEqual(cookies, [{ name: "_vercel_jwt", value: "abc.def", url: `http://127.0.0.1:${port}` }]);
    assert.deepEqual(seen, ["/pricing KEY true"]); // one request, to the deployment only
  } finally {
    server.close();
  }
});

test("with design changes, the section titles each change, and each thread gets only its own", () => {
  const shots: Shot[] = [
    { page: "/pricing", size: "desktop", side: "after", png, focused: true, change: 0 },
    { page: "/pricing", size: "desktop", side: "before", png, focused: true, change: 0 },
    { page: "/pricing", size: "desktop", side: "after", png, change: 1 },
    { page: "/about", size: "desktop", side: "after", note: "it needs a login", change: 2 },
  ];
  assert.equal(fileName(shots[0]!), "1-pricing-desktop-after.png");
  const text = screensSection(shots, url, "abcdef1", true, ["desktop"], true, ["New heading", "Wider <cards>", "Team photo"]).join("\n");
  assert.match(text, /\*\*1\. New heading · `\/pricing`\*\*[\s\S]*1-pricing-desktop-before[\s\S]*\*\*2\. Wider &lt;cards> · `\/pricing`\*\*/);
  assert.match(text, /Couldn't photograph `\/about`: it needs a login/);
  const one = threadShots(shots.filter((s) => s.change === 0), url, "abcdef1", true, ["desktop"], true).join("\n");
  assert.match(one, /outlined in red/);
  assert.match(one, /1-pricing-desktop-before[\s\S]*1-pricing-desktop-after/);
  assert.doesNotMatch(one, /2-pricing|New heading/);
  assert.deepEqual(threadShots(shots.filter((s) => s.change === 2), url, "abcdef1", true, ["desktop"], true), ["_No screenshots of the preview of `abcdef1`: it needs a login._"]);
  // A "before" outlined without its "after" doesn't count as the change outlined.
  const lonely: Shot[] = [{ page: "/", size: "desktop", side: "after", png, change: 0 }, { page: "/", size: "desktop", side: "before", png, focused: true, change: 0 }];
  assert.doesNotMatch(threadShots(lonely, url, "abcdef1", true, ["desktop"], true).join("\n"), /outlined in red/);
  assert.match(threadShots(shots.filter((s) => s.change === 1), url, "abcdef1", true, ["desktop"], true).join("\n"), /couldn't find the change's text/);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { around, bypassCookies, fileName, locate, noteFor, screensSection, sizesFor, type Shot } from "../src/screens.ts";
import { createServer } from "node:http";
import { section, sectionOf, withSection } from "../src/markdown.ts";
import { ConfigError, screensConfig } from "@vera/rules";
import { isPagePath, parsePages } from "@vera/agents/pages";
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
  const d = { sizes: "desktop" as const, pages: [] };
  assert.deepEqual(sizesFor(d, false, false), ["desktop"]);
  assert.deepEqual(sizesFor(d, true, false), ["desktop", "phone"]);
  assert.deepEqual(sizesFor(d, false, true), ["desktop", "phone"]);
  assert.deepEqual(sizesFor({ sizes: "phone", pages: [] }, false, false), ["phone"]);
  assert.deepEqual(sizesFor({ sizes: "both", pages: [] }, false, false), ["desktop", "phone"]);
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
  assert.deepEqual(screensConfig(null), { sizes: "desktop", pages: [] });
  assert.deepEqual(screensConfig("lead: '@a'\n"), { sizes: "desktop", pages: [] });
  assert.deepEqual(screensConfig("screens: both\npages: [/pricing, /, /a, /b]\n"), { sizes: "both", pages: ["/pricing", "/", "/a"] });
  assert.throws(() => screensConfig("screens: tablet\n"), ConfigError);
  assert.throws(() => screensConfig("pages: [pricing]\n"), ConfigError);
  assert.throws(() => screensConfig("pages: ['/a`b']\n"), ConfigError);
});

const message = (text: string) => ({ stop_reason: "end_turn", content: [{ type: "text", text }] }) as unknown as Anthropic.Message;

test("the pages pick keeps up to three safe paths, and falls back to the home page", () => {
  assert.deepEqual(parsePages(message(JSON.stringify({ pages: ["/pricing", "/pricing", "https://evil.com", "//evil.com", "/a b", "/x`y", "/../etc", "/ok", "/more"], phone: true }))), { pages: ["/pricing", "/ok", "/more"], phone: true, find: [] });
  assert.deepEqual(parsePages(message(JSON.stringify({ pages: ["nope"], phone: false }))), { pages: ["/"], phone: false, find: [] });
  // The change's text: one line each, the old wording defaulting to the new, nothing paragraph-long.
  const find = [{ now: " CV\n", was: "Resume" }, { now: "Pricing", was: "" }, { now: "x".repeat(81), was: "y" }, { now: "a", was: "b" }, { now: "c", was: "d" }];
  assert.deepEqual(parsePages(message(JSON.stringify({ pages: ["/"], phone: false, find })))!.find, [{ now: "CV", was: "Resume" }, { now: "Pricing", was: "Pricing" }, { now: "a", was: "b" }]);
  assert.equal(parsePages(message("not json")), null);
  assert.ok(isPagePath("/settings/billing?tab=2"));
  assert.ok(!isPagePath("/<img>"));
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

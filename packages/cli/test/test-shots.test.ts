import { test } from "node:test";
import assert from "node:assert/strict";
import { isTestShot, OPEN_PAGES, pageOf, testShots, testShotsSection } from "../src/test-shots.ts";

const file = (path: string, status = "modified", previous?: string) => ({ path, status, additions: 0, deletions: 0, ...(previous ? { previous } : {}) });
const pull = (files: ReturnType<typeof file>[]) => ({ ref: { owner: "o", repo: "r", number: 7, url: "" }, files, headSha: "head1", baseSha: "base1", headRepo: "fork/r" });

test("screenshots are images in the usual test folders, or ones the team names", () => {
  assert.ok(isTestShot("tests/screens/home-index-1440-light.png"));
  assert.ok(isTestShot("e2e/home.spec.ts-snapshots/hero-1-chromium-linux.png"));
  assert.ok(isTestShot("src/__image_snapshots__/button-test-tsx-renders-1-snap.png"));
  assert.ok(isTestShot("docs/screenshots/setup.jpg"));
  assert.ok(!isTestShot("public/logo.png"));
  assert.ok(!isTestShot("tests/screens/notes.md"));
  assert.ok(!isTestShot("tests/visual/home.png"));
  assert.ok(isTestShot("tests/visual/home.png", ["tests/visual/"]));
});

test("a file name says which page, and which version of it", () => {
  assert.deepEqual(pageOf("tests/screens/home-index-1440-light.png"), { group: "tests/screens/home-index", page: "home-index", variant: "1440 light", rank: 161.44 });
  assert.equal(pageOf("tests/screens/home-index-390-dark.png").page, "home-index");
  assert.ok(pageOf("tests/screens/home-index-1440-light.png").rank > pageOf("tests/screens/home-index-1440-dark.png").rank);
  assert.ok(pageOf("a.spec.ts-snapshots/hero-1-chromium-linux.png").rank > pageOf("a.spec.ts-snapshots/hero-1-webkit-linux.png").rank);
  assert.equal(pageOf("a.spec.ts-snapshots/hero-1-chromium-linux.png").page, "hero");
  assert.equal(pageOf("tests/screens/1440-dark.png").page, "1440-dark"); // nothing but versions: the whole name
});

test("before is the base branch's file and after the pull request's, from the right repos", () => {
  const shots = testShots(pull([file("tests/screens/a b-1440-light.png"), file("tests/screens/new-1440-light.png", "added"), file("tests/screens/old-1440-light.png", "removed"), file("tests/screens/moved-1440-light.png", "renamed", "tests/screens/was-1440-light.png"), file("src/app.ts")]));
  assert.equal(shots.length, 4);
  assert.equal(shots[0]!.before, "https://github.com/o/r/blob/base1/tests/screens/a%20b-1440-light.png?raw=true");
  assert.equal(shots[0]!.after, "https://github.com/fork/r/blob/head1/tests/screens/a%20b-1440-light.png?raw=true");
  assert.equal(shots[1]!.before, null);
  assert.equal(shots[2]!.after, null);
  assert.match(shots[3]!.before!, /was-1440-light\.png/);
  const { baseSha: _, ...noBase } = pull([file("tests/screens/x.png")]);
  assert.deepEqual(testShots(noBase), []);
});

test("the section shows one pair per page, folds the other versions, and at most six pages open", () => {
  const names = ["home-index", "hub", "part", "motion", "about", "work", "studies", "log"];
  const files = names.flatMap((n) => ["1440-light", "1440-dark", "390-light", "390-dark"].map((v) => file(`tests/screens/${n}-${v}.png`)));
  const text = testShotsSection(testShots(pull(files)), "main").join("\n");
  assert.match(text, /###### FROM YOUR TESTS/);
  assert.match(text, /32 changed, across 8 pages/);
  assert.match(text, /\*\*home-index\*\* · 1440 light\n\n\| Before \| After \|/);
  assert.match(text, /<details><summary>3 more of home-index<\/summary>[\s\S]*_1440 dark_/);
  assert.match(text, /<details><summary>2 more pages: studies, log<\/summary>/);
  assert.equal(OPEN_PAGES, 6);
  const added = testShotsSection(testShots(pull([file("tests/screens/new-1440-light.png", "added")])), "main").join("\n");
  assert.match(added, /\| _New_ \| <a href=/);
  assert.deepEqual(testShotsSection([], "main"), []);
});

test("file names can't break out of the comment's markup", () => {
  const text = testShotsSection(testShots(pull([file('tests/screens/x"><script>|`y`.png'), file("tests/screens/[go](https://evil.example)\n| row.png")])), "main").join("\n");
  assert.ok(!text.includes("<script>"));
  assert.ok(!text.includes('x">'));
  assert.ok(!text.includes("[go](https"));
  assert.ok(!/\n\| row/.test(text));
});

test("names in HTML stay as they are; names in Markdown are escaped", () => {
  const files = ["1440-light", "1440-dark"].map((v) => file(`tests/screens/home(2)-${v}.png`));
  const text = testShotsSection(testShots(pull(files)), "main").join("\n");
  assert.match(text, /\*\*home\\\(2\\\)\*\*/);
  assert.match(text, /<summary>1 more of home\(2\)<\/summary>/);
  assert.match(text, /alt="home\(2\) 1440 light before"/);
});

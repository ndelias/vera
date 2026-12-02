import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { explain, HELP, version } from "../src/solo.ts";
import { claudeDir, describe, install, plan, skillSource } from "../src/setup.ts";

test("the help shows what a person runs, not the Action's commands", () => {
  assert.match(HELP, /npx vera-agents review <pull request link>/);
  assert.match(HELP, /npx vera-agents setup/);
  assert.doesNotMatch(HELP, /sign-off|--comment-id|--sha/);
});

test("the version comes from the vera-agents package above, or says dev", () => {
  const dir = mkdtempSync(join(tmpdir(), "vera-"));
  try {
    mkdirSync(join(dir, "dist", "cli"), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "vera-agents", version: "9.8.7" }));
    assert.equal(version(join(dir, "dist", "cli")), "9.8.7");
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "something-else", version: "1.0.0" }));
    assert.equal(version(join(dir, "dist", "cli")), "dev");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Anthropic's errors are said in words, with what to do", () => {
  const err = (Cls: new (...a: never[]) => Error, status: number, message: string) =>
    new (Cls as unknown as new (s: number, e: unknown, m: string, h: Headers) => Error)(status, { error: { message } }, message, new Headers());
  assert.match(explain(err(Anthropic.AuthenticationError, 401, "invalid x-api-key")), /didn't accept ANTHROPIC_API_KEY/);
  assert.match(explain(err(Anthropic.RateLimitError, 429, "rate")), /rate limit/);
  assert.match(explain(err(Anthropic.BadRequestError, 400, "Your credit balance is too low")), /out of credit/);
  assert.equal(explain(new Error("GitHub 404 for /x.")), "GitHub 404 for /x.");
});

test("setup adds the skill, says when it's current, and keeps an older copy when updating", () => {
  const dir = mkdtempSync(join(tmpdir(), "vera-claude-"));
  try {
    const first = plan(dir, "skill v1");
    assert.equal(first.action, "add");
    assert.ok(first.found);
    install(first, "skill v1");
    assert.equal(readFileSync(first.target, "utf8"), "skill v1");
    assert.equal(plan(dir, "skill v1").action, "current");
    const next = plan(dir, "skill v2");
    assert.equal(next.action, "update");
    install(next, "skill v2");
    assert.equal(readFileSync(next.target, "utf8"), "skill v2");
    assert.equal(readFileSync(`${next.target}.bak`, "utf8"), "skill v1");
    assert.equal(plan(join(dir, "missing"), "x").found, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("setup says what it will do and what's missing, without showing secrets", () => {
  const p = { target: "/home/a/.claude/skills/vera-review/SKILL.md", action: "add" as const, found: false };
  const text = describe(p, "0.12.0", false, "out").join("\n");
  assert.match(text, /Add the Vera skill \(vera-agents 0\.12\.0\)/);
  assert.match(text, /isn't there yet: is Claude Code installed/);
  assert.match(text, /✗ ANTHROPIC_API_KEY isn't set/);
  assert.match(text, /gh auth login/);
  assert.match(describe({ ...p, found: true }, "0.12.0", true, "in").join("\n"), /✓ ANTHROPIC_API_KEY is set[\s\S]*✓ gh is logged in/);
  assert.equal(claudeDir({ CLAUDE_CONFIG_DIR: "/x" }, "/home/a"), "/x");
  assert.equal(claudeDir({}, "/home/a"), "/home/a/.claude");
  // The repo's own skill is found from the source tree.
  const src = skillSource();
  assert.ok(src && existsSync(src) && readFileSync(src, "utf8").includes("name: vera-review"));
});

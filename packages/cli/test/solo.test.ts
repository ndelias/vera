import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { explain, HELP, MISSING_KEY, version } from "../src/solo.ts";
import { findKey, keyFile, runsDir, saveKey, shown } from "../src/key.ts";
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
  const action = process.env.GITHUB_ACTIONS;
  try {
    delete process.env.GITHUB_ACTIONS;
    assert.match(explain(err(Anthropic.AuthenticationError, 401, "invalid x-api-key")), /didn't accept the key Vera used[\s\S]*setup --key/);
    process.env.GITHUB_ACTIONS = "true";
    assert.match(explain(err(Anthropic.AuthenticationError, 401, "invalid x-api-key")), /didn't accept ANTHROPIC_API_KEY/);
  } finally {
    if (action === undefined) delete process.env.GITHUB_ACTIONS;
    else process.env.GITHUB_ACTIONS = action;
  }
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
  const text = describe(p, "0.12.0", null, "out").join("\n");
  assert.match(text, /Add the Vera skill \(vera-agents 0\.12\.0\)/);
  assert.match(text, /isn't there yet: is Claude Code installed/);
  assert.match(text, /✗ No Anthropic key for Vera yet[\s\S]*save it for Vera next/);
  assert.doesNotMatch(text, /shell profile/);
  assert.match(text, /gh auth login/);
  assert.match(describe({ ...p, found: true }, "0.12.0", "saved", "in").join("\n"), /✓ Vera's Anthropic key is saved \(~\/\.config\/vera\/key, only you can read it\)[\s\S]*✓ gh is logged in/);
  assert.match(describe(p, "0.12.0", "VERA_ANTHROPIC_API_KEY", "in").join("\n"), /✓ Vera's Anthropic key: VERA_ANTHROPIC_API_KEY/);
  assert.match(describe(p, "0.12.0", "ANTHROPIC_API_KEY", "in").join("\n"), /ANTHROPIC_API_KEY from your shell\. Claude Code reads that name too[\s\S]*take it out of your profile/);
  // A key in a .env file isn't in the shell, so Claude Code never sees it: no profile to clean up.
  const dotenv = describe(p, "0.12.0", ".env", "in").join("\n");
  assert.match(dotenv, /in a \.env file here, so it works only in this folder[\s\S]*works in every repo/);
  assert.doesNotMatch(dotenv, /profile|Claude Code reads/);
  assert.equal(claudeDir({ CLAUDE_CONFIG_DIR: "/x" }, "/home/a"), "/x");
  assert.equal(claudeDir({}, "/home/a"), "/home/a/.claude");
  // The repo's own skill is found from the source tree.
  const src = skillSource();
  assert.ok(src && existsSync(src) && readFileSync(src, "utf8").includes("name: vera-review"));
});

test("Vera's own key: its variable, then the saved key, then ANTHROPIC_API_KEY; saved only for this user", () => {
  const dir = mkdtempSync(join(tmpdir(), "vera-key-"));
  try {
    const env = { XDG_CONFIG_HOME: dir } as NodeJS.ProcessEnv;
    const file = keyFile(env);
    assert.equal(file, join(dir, "vera", "key"));
    assert.equal(keyFile({}, "/home/a"), "/home/a/.config/vera/key");
    assert.equal(shown("/home/a/.config/vera/key", "/home/a"), "~/.config/vera/key");
    assert.equal(findKey(env, file), null);
    assert.deepEqual(findKey({ ...env, ANTHROPIC_API_KEY: "sk-ant-shared" }, file), { key: "sk-ant-shared", from: "ANTHROPIC_API_KEY" });
    saveKey("  sk-ant-saved \n", file);
    assert.equal((statSync(file).mode & 0o777).toString(8), "600");
    assert.equal((statSync(join(dir, "vera")).mode & 0o777).toString(8), "700");
    // What was saved for Vera wins over a key that's in the shell for something else.
    assert.deepEqual(findKey({ ...env, ANTHROPIC_API_KEY: "sk-ant-shared" }, file), { key: "sk-ant-saved", from: "saved" });
    assert.deepEqual(findKey({ ...env, VERA_ANTHROPIC_API_KEY: "sk-ant-own", ANTHROPIC_API_KEY: "x" }, file), { key: "sk-ant-own", from: "VERA_ANTHROPIC_API_KEY" });
    // Saving again replaces it, and a file someone loosened is made private again.
    writeFileSync(file, "old", { mode: 0o644 });
    chmodSync(join(dir, "vera"), 0o755);
    saveKey("sk-ant-new", file);
    assert.equal(readFileSync(file, "utf8"), "sk-ant-new\n");
    assert.equal((statSync(file).mode & 0o777).toString(8), "600");
    assert.equal((statSync(join(dir, "vera")).mode & 0o777).toString(8), "700");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.match(MISSING_KEY, /npx vera-agents setup --key/);
  assert.equal(runsDir({}, "/home/a"), "/home/a/.config/vera/runs", "run logs sit beside the key, not in the repo");
  assert.equal(runsDir({ XDG_CONFIG_HOME: "/x" }, "/home/a"), "/x/vera/runs");
  assert.doesNotMatch(MISSING_KEY, /export ANTHROPIC_API_KEY/);
  assert.match(HELP, /VERA_ANTHROPIC_API_KEY/);
});

test("a key in a .env file is found, and said to be from there rather than the shell", () => {
  const dir = mkdtempSync(join(tmpdir(), "vera-dotenv-"));
  const was = { a: process.env.ANTHROPIC_API_KEY, v: process.env.VERA_ANTHROPIC_API_KEY };
  try {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.VERA_ANTHROPIC_API_KEY;
    mkdirSync(join(dir, "repo", "src"), { recursive: true });
    writeFileSync(join(dir, "repo", ".env"), "ANTHROPIC_API_KEY='sk-ant-file'\n");
    const none = join(dir, "nothing-saved");
    assert.deepEqual(findKey(process.env, none, join(dir, "repo", "src")), { key: "sk-ant-file", from: ".env" });
    assert.equal(findKey(process.env, none, dir), null, "outside the folder, there's no key");
    process.env.ANTHROPIC_API_KEY = "sk-ant-shell";
    assert.deepEqual(findKey(process.env, none, join(dir, "repo")), { key: "sk-ant-shell", from: "ANTHROPIC_API_KEY" }, "the shell's wins over the file");
  } finally {
    if (was.a === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = was.a;
    if (was.v === undefined) delete process.env.VERA_ANTHROPIC_API_KEY; else process.env.VERA_ANTHROPIC_API_KEY = was.v;
    rmSync(dir, { recursive: true, force: true });
  }
});

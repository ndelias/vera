import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));

/** Runs the CLI the way a person does, with no keys or GitHub login around, in an empty folder.
 * None of these reach the network: each stops before Vera reads anything from GitHub. */
function vera(...args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "vera-main-"));
  try {
    const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: dir, XDG_CONFIG_HOME: join(dir, ".config") };
    const r = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", MAIN, ...args], { cwd: dir, env, encoding: "utf8", input: "" });
    return { code: r.status, out: r.stdout, err: r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("help and version exit 0", () => {
  for (const a of [[], ["--help"], ["help"]]) {
    const r = vera(...a);
    assert.equal(r.code, 0);
    assert.match(r.out, /npx vera-agents review/);
  }
  assert.equal(vera("--version").code, 0);
});

test("a command that doesn't exist exits 2, even one named like an object's own property", () => {
  for (const name of ["nope", "constructor", "toString"]) {
    const r = vera(name);
    assert.equal(r.code, 2, name);
    assert.match(r.err, new RegExp(`there's no "${name}" command`));
  }
});

test("a command that takes a pull request asks for one", () => {
  for (const name of ["sign-off", "screens"]) {
    const r = vera(name);
    assert.equal(r.code, 2);
    assert.match(r.err, /^Usage: vera review/);
  }
});

test("review answers a bad link before it asks for a key", () => {
  const r = vera("review", "not-a-link");
  assert.equal(r.code, 2);
  assert.match(r.err, /^vera: /);
  assert.doesNotMatch(r.err, /setup --key/);
});

test("review with no key says how to save one, and exits 2", () => {
  const r = vera("review", "https://github.com/a/b/pull/1");
  assert.equal(r.code, 2);
  assert.match(r.err, /npx vera-agents setup --key/);
});

test("--json with --no-verify is refused before the review runs, not after it's paid for", () => {
  const r = vera("review", "https://github.com/a/b/pull/1", "--json", "--no-verify");
  assert.equal(r.code, 2);
  assert.match(r.err, /--json is the organized review/);
});

test("setup ends with its own exit code and runs nothing after it", () => {
  // Outside a terminal, without --yes, setup writes nothing and says so.
  const r = vera("setup");
  assert.equal(r.code, 0);
  assert.match(r.out, /Nothing written/);
  assert.doesNotMatch(r.out + r.err, /Usage:|there's no/);
});

test("the screens command without the repo's key warns and exits 0", () => {
  const r = vera("screens", "https://github.com/a/b/pull/1");
  assert.equal(r.code, 0);
  assert.match(r.out, /Without the repo's ANTHROPIC_API_KEY/);
});

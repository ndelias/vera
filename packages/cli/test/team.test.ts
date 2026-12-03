import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fromVeraYml } from "@vera/rules";
import { byCommit, hasIdToken, outdated, PR_BODY, starterVeraYml, teamPlan, updateWorkflow, workflowFor, type TeamState } from "../src/team.ts";

const pin = "ndelias/vera@0123456789abcdef0123456789abcdef01234567 # v0.15.0";

test("the workflow it writes is SETUP.md's, pinned by commit", () => {
  const setup = /```yaml\n([\s\S]*?)```/.exec(readFileSync(new URL("../../../SETUP.md", import.meta.url), "utf8"))![1]!;
  const norm = (s: string) => s.replace(/uses: ndelias\/vera@[^\n]*/, "uses: PIN");
  assert.equal(norm(workflowFor(pin, false)), norm(setup));
  assert.match(workflowFor(pin, false), /uses: ndelias\/vera@0123456789abcdef0123456789abcdef01234567 # v0\.15\.0/);
  assert.match(workflowFor(pin, true), /vercel-bypass: \$\{\{ secrets\.VERCEL_AUTOMATION_BYPASS_SECRET \}\}/);
  assert.doesNotMatch(workflowFor(pin, false), /vercel-bypass/);
});

test("an existing Vera workflow keeps the team's edits: only the version and id-token change", () => {
  const old = "name: Mine\non:\n  pull_request:\npermissions:\n  contents: read\n  pull-requests: write\njobs:\n  review:\n    runs-on: self-hosted\n    steps:\n      - uses: ndelias/vera@v0.9.1\n        with:\n          anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}\n";
  const out = updateWorkflow(old, pin, false)!;
  assert.match(out, /uses: ndelias\/vera@0123456789abcdef/);
  assert.match(out, /permissions:\n  id-token: write\n  contents: read/);
  assert.match(out, /runs-on: self-hosted/);
  assert.equal(updateWorkflow(out, pin, false), out); // already current
  assert.match(updateWorkflow(old, pin, true)!, /anthropic-api-key:[^\n]*\n          vercel-bypass:/);
  assert.equal(updateWorkflow("jobs:\n  x:\n    steps:\n      - uses: actions/checkout@v4\n", pin, false), null);
  assert.ok(outdated(old));
  assert.ok(hasIdToken(out));
  // No top-level permissions: id-token can't be added, and setup says so instead of claiming it.
  const loose = old.replace("permissions:\n  contents: read\n  pull-requests: write\n", "");
  assert.ok(!hasIdToken(updateWorkflow(loose, pin, false)!));
  assert.ok(hasIdToken("permissions: write-all\n"));
});

test("lines it adds to a team's workflow follow that file's indentation", () => {
  const four = "on:\n    pull_request:\npermissions:\n    contents: read\njobs:\n    review:\n        runs-on: ubuntu-latest\n        steps:\n            -   uses: ndelias/vera@v0.9.1\n                with:\n                    anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}\n";
  const out = updateWorkflow(four, pin, true)!;
  assert.match(out, /^permissions:\n    id-token: write\n    contents: read\n/m);
  assert.match(out, /\n                    anthropic-api-key: [^\n]*\n                    vercel-bypass: \$\{\{ secrets\.VERCEL_AUTOMATION_BYPASS_SECRET \}\}\n/);
  // A permissions block with a trailing space still gets id-token, at its own indentation.
  assert.match(updateWorkflow(four.replace("permissions:\n", "permissions: \n"), pin, false)!, /permissions:\n    id-token: write\n/);
  assert.ok(!outdated(workflowFor(pin, false)));
});

test("the starter .vera.yml is valid and makes the person the lead", () => {
  const o = fromVeraYml(starterVeraYml("ana"));
  assert.equal(o.areas[0]!.name, "App");
  assert.equal(o.people[0]!.handle, "@ana");
});

test("the plan says what it will do, and what needs someone else", () => {
  const s: TeamState = { repo: "acme/web", defaultBranch: "main", admin: true, login: "ana", workflow: "add", old: false, noToken: false, pin, keySet: false, starter: true, vercel: true, bypassSet: false };
  const text = teamPlan(s).join("\n");
  assert.match(text, /1\. Add \.github\/workflows\/vera\.yml, running v0\.15\.0/);
  assert.match(text, /Save the Anthropic key as the repo's secret/);
  assert.match(text, /starter \.vera\.yml with you \(@ana\) as lead/);
  assert.match(text, /4\. Vercel locks previews/);
  assert.match(text, /Nothing goes straight to main/);
  assert.match(text, /installations\/new/);
  assert.match(teamPlan({ ...s, admin: false }).join("\n"), /only a repo admin can see or add it: if it isn't there yet/);
  assert.match(teamPlan({ ...s, workflow: "update", old: true }).join("\n"), /from before screenshots/);
  assert.match(teamPlan({ ...s, keySet: true }).join("\n"), /already a secret on this repo: kept/);
  const loose = teamPlan({ ...s, workflow: "update", noToken: true }).join("\n");
  assert.match(loose, /only the version changes/);
  assert.match(loose, /comments come from github-actions instead of Vera/);
  assert.doesNotMatch(loose, /id-token: write change/);
  assert.doesNotMatch(text, /by its tag/);
  assert.match(teamPlan({ ...s, pin: "ndelias/vera@v0.15.0" }).join("\n"), /by its tag \(its exact commit couldn't be read\)/);
});

test("the pull request says how Vera is pinned, truthfully", () => {
  const s: TeamState = { repo: "acme/web", defaultBranch: "main", admin: true, login: "ana", workflow: "add", old: false, noToken: false, pin, keySet: true, starter: false, vercel: false, bypassSet: true };
  assert.ok(byCommit(pin));
  assert.ok(!byCommit("ndelias/vera@v0.15.0"));
  assert.match(PR_BODY(s), /pinned by commit/);
  assert.match(PR_BODY(s), /`id-token: write` lets the job ask GitHub for a short-lived token/);
  assert.match(PR_BODY(s), /the code and the Anthropic key stay in the run/);
  assert.doesNotMatch(PR_BODY({ ...s, noToken: true }), /lets the job ask GitHub/);
  assert.match(PR_BODY({ ...s, pin: "ndelias/vera@v0.15.0" }), /pinned by its release tag/);
  assert.doesNotMatch(PR_BODY({ ...s, pin: "ndelias/vera@v0.15.0" }), /pinned by commit/);
  assert.match(PR_BODY({ ...s, workflow: "update", noToken: true }), /id-token: write. wasn't added/);
});

// `npx vera-agents setup --team` (Nahuel's calls, 2 Dec 2026): Vera on a team's repo in one
// command. Run inside the repo with gh logged in. It says what it will do and asks first;
// then it saves the Anthropic key as the repo's secret (from a hidden prompt, or the key in
// the shell if the person says so), puts the workflow on a vera-setup branch, opens a pull
// request, and points to the one-click Vera Agents install. Nothing goes straight to the
// default branch, and secrets are never printed or written to a file.

import { execFileSync } from "node:child_process";

export const WORKFLOW_PATH = ".github/workflows/vera.yml";
export const BRANCH = "vera-setup";
export const APP_INSTALL = "https://github.com/apps/vera-agents/installations/new";

/** The workflow from SETUP.md, with Vera pinned (`uses: <pin>`) and, for Vercel, the bypass key. */
export function workflowFor(pin: string, vercel: boolean): string {
  return `name: Vera review
on:
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
  pull_request_review:
    types: [submitted, dismissed]
  issue_comment:
    types: [created]
  pull_request_review_comment:
    types: [created]
  deployment_status:
permissions:
  contents: write
  pull-requests: write
  checks: write
  deployments: read
  id-token: write
concurrency:
  group: vera-\${{ github.event_name == 'pull_request' && 'review' || github.event_name == 'deployment_status' && 'screens' || 'sign-off' }}-\${{ github.event.pull_request.number || github.event.issue.number || github.event.deployment.sha }}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}
jobs:
  review:
    if: >-
      (github.event_name == 'pull_request' && !github.event.pull_request.draft) ||
      github.event_name == 'pull_request_review' ||
      (github.event_name == 'issue_comment' && github.event.issue.pull_request && (contains(github.event.comment.body, '/vera sign') || contains(github.event.comment.body, '/vera phone'))) ||
      github.event_name == 'pull_request_review_comment' ||
      (github.event_name == 'deployment_status' && github.event.deployment_status.state == 'success')
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: ${pin}
        with:
          anthropic-api-key: \${{ secrets.ANTHROPIC_API_KEY }}
${vercel ? "          vercel-bypass: ${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}\n" : ""}`;
}

/** An existing Vera workflow, moved to `pin` with id-token: write added, everything else kept.
 * Null when the text doesn't run Vera. */
export function updateWorkflow(text: string, pin: string, vercel: boolean): string | null {
  if (!/uses:\s*ndelias\/vera@/.test(text)) return null;
  let out = text.replace(/uses:\s*ndelias\/vera@[^\n]*/, `uses: ${pin}`);
  // Added lines take the indentation of the lines around them, so a file indented its own way stays valid.
  if (!hasIdToken(out)) out = out.replace(/^permissions:[ \t]*\n([ \t]+)(?=\S)/m, (_m, indent: string) => `permissions:\n${indent}id-token: write\n${indent}`);
  if (vercel && !/vercel-bypass:/.test(out)) out = out.replace(/^([ \t]*)(anthropic-api-key:[^\n]*\n)/m, (_m, indent: string, line: string) => `${indent}${line}${indent}vercel-bypass: \${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}\n`);
  return out;
}

/** A first .vera.yml, when the repo has neither one nor CODEOWNERS: the person running setup leads. */
export function starterVeraYml(login: string): string {
  return `# Who reviews what, for Vera (https://github.com/ndelias/vera/blob/main/examples/vera.yml).
# Add people and areas as the team grows; without areas, the lead is asked.
lead: "@${login}"
people:
  - { handle: "@${login}", role: engineer, areas: [App] }
areas:
  - name: App
    paths: ["*"]
`;
}

/** The workflow lets the job ask for an OIDC token, which posting as Vera Agents needs. */
export const hasIdToken = (text: string) => /^\s*id-token:\s*write/m.test(text) || /^permissions:\s*write-all/m.test(text);

/** The release a pin runs, for people: "v0.15.0". */
const pinLabel = (pin: string) => pin.split(" # ")[1] ?? pin.replace(/^ndelias\/vera@/, "");

/** Pinned to an exact commit, not a tag that can move. */
export const byCommit = (pin: string) => /@[0-9a-f]{40}\b/.test(pin);

/** An existing workflow from before screenshots: no trigger for finished previews. */
export const outdated = (text: string) => !/^\s*deployment_status:/m.test(text);

export type TeamState = {
  repo: string;
  defaultBranch: string;
  admin: boolean;
  login: string;
  workflow: "add" | "update" | "current";
  /** The existing workflow predates screenshots (no deployment_status trigger). */
  old: boolean;
  /** The existing workflow has no top-level permissions block, so id-token: write can't be added
   * without changing what else the job may do: comments come from github-actions, not Vera. */
  noToken: boolean;
  pin: string;
  keySet: boolean;
  starter: boolean;
  vercel: boolean;
  bypassSet: boolean;
};

/** What setup --team will do, before it does it. */
export function teamPlan(s: TeamState): string[] {
  return [
    `Set up Vera for ${s.repo}:`,
    `  1. ${s.workflow === "add" ? "Add" : s.workflow === "update" ? "Update" : "Keep"} ${WORKFLOW_PATH}, running ${pinLabel(s.pin)}${byCommit(s.pin) ? "" : " by its tag (its exact commit couldn't be read)"}${s.workflow === "update" ? (s.noToken ? " (only the version changes)" : " (only the version and id-token: write change)") : ""}`,
    ...(s.noToken ? ["     It has no top-level permissions block, so setup can't add id-token: write without changing what else the job may do.",
      "     Until the job's permissions include id-token: write, Vera's comments come from github-actions instead of Vera."] : []),
    ...(s.old ? ["     It's from before screenshots (no trigger for finished previews): you can replace it with the current one next"] : []),
    s.keySet ? "  2. ANTHROPIC_API_KEY is already a secret on this repo: kept"
      : s.admin ? "  2. Save the Anthropic key as the repo's secret ANTHROPIC_API_KEY (you choose the key next; it's never shown)"
      : "  2. The repo needs ANTHROPIC_API_KEY as a secret, and only a repo admin can see or add it: if it isn't there yet, you'll get the line to send them",
    ...(s.starter ? [`  3. Add a starter .vera.yml with you (@${s.login}) as lead: there's no .vera.yml or CODEOWNERS yet`] : []),
    ...(s.vercel && !s.bypassSet ? [`  ${s.starter ? 4 : 3}. Vercel locks previews: optionally save its bypass key so design calls get screenshots`] : []),
    `  Then open a pull request from a ${BRANCH} branch, for you to merge. Nothing goes straight to ${s.defaultBranch}.`,
    "",
    `Last, one click from you: install Vera Agents on ${s.repo}, so comments come from Vera (${APP_INSTALL}).`,
  ];
}

/** gh, with its output. Throws gh's own message when it fails; `input` goes to gh's stdin and nowhere else. */
export function gh(args: string[], input?: string): string {
  try {
    return execFileSync("gh", args, { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], timeout: 30_000, ...(input !== undefined ? { input } : {}) }).trim();
  } catch (e) {
    const err = e as { stderr?: string; message: string };
    throw new Error((err.stderr || err.message).split("\n")[0]!.replace(/^gh: /, ""));
  }
}
const ghJson = <T>(args: string[]): T => JSON.parse(gh(args)) as T;

/** gh's error for something that isn't there. */
export const notFound = (e: unknown) => /HTTP 404|Not Found/i.test((e as Error).message);

/** A file on a branch, or null when GitHub says it isn't there. Any other error is thrown: a
 * failed read mustn't look like a missing file. */
export function fileOn(repo: string, path: string, ref: string): { text: string; sha: string } | null {
  try {
    const f = ghJson<{ content: string; sha: string }>(["api", `repos/${repo}/contents/${path}?ref=${encodeURIComponent(ref)}`]);
    return { text: Buffer.from(f.content, "base64").toString("utf8"), sha: f.sha };
  } catch (e) {
    if (notFound(e)) return null;
    throw new Error(`couldn't read ${path} on ${repo}: ${(e as Error).message}. Nothing changed; try again in a minute.`);
  }
}

/** The commit to pin: the release tag for this version, by its exact commit; the tag itself when
 * that can't be read. VERA_PIN overrides, for trying an unreleased build. */
export function pinFor(version: string): string {
  if (process.env.VERA_PIN?.trim()) return process.env.VERA_PIN.trim();
  try {
    let ref = ghJson<{ object: { sha: string; type: string } }>(["api", `repos/ndelias/vera/git/ref/tags/v${version}`]).object;
    if (ref.type === "tag") ref = ghJson<{ object: { sha: string; type: string } }>(["api", `repos/ndelias/vera/git/tags/${ref.sha}`]).object;
    return `ndelias/vera@${ref.sha} # v${version}`;
  } catch {
    return `ndelias/vera@v${version}`;
  }
}

/** Reads the repo: who's running this, the default branch, what's there already. */
export function readState(repoArg: string | undefined, version: string): TeamState {
  const view = ghJson<{ nameWithOwner: string; defaultBranchRef: { name: string }; viewerPermission: string }>(
    ["repo", "view", ...(repoArg ? [repoArg] : []), "--json", "nameWithOwner,defaultBranchRef,viewerPermission"]);
  const repo = view.nameWithOwner;
  const def = view.defaultBranchRef.name;
  const login = gh(["api", "user", "--jq", ".login"]);
  const admin = view.viewerPermission === "ADMIN";
  const pin = pinFor(version);
  const current = fileOn(repo, WORKFLOW_PATH, def);
  const updated = current ? updateWorkflow(current.text, pin, false) : null;
  const workflow = !current || updated === null ? "add" : updated === current.text ? "current" : "update";
  const old = !!current && updated !== null && outdated(current.text);
  const noToken = updated !== null && !hasIdToken(updated);
  // Only admins can see the repo's secrets. For an admin a failed listing is an error, not "no key":
  // otherwise setup would ask for a key and replace the team's.
  let secrets: string[] = [];
  if (admin) {
    try {
      secrets = gh(["secret", "list", "--repo", repo, "--json", "name", "--jq", ".[].name"]).split("\n").filter(Boolean);
    } catch (e) {
      throw new Error(`couldn't list the secrets on ${repo}: ${(e as Error).message}. Nothing changed; try again in a minute.`);
    }
  }
  const owners = [".vera.yml", "CODEOWNERS", ".github/CODEOWNERS", "docs/CODEOWNERS"].some((p) => fileOn(repo, p, def));
  let vercel = !!fileOn(repo, "vercel.json", def);
  if (!vercel) vercel = ghJson<{ creator: { login: string } | null }[]>(["api", `repos/${repo}/deployments?per_page=10`]).some((d) => d.creator?.login === "vercel[bot]");
  return { repo, defaultBranch: def, admin, login, workflow, old, noToken, pin, keySet: secrets.includes("ANTHROPIC_API_KEY"), starter: !owners, vercel, bypassSet: secrets.includes("VERCEL_AUTOMATION_BYPASS_SECRET") };
}

/** Saves a secret on the repo: the value goes to gh on stdin, never on a command line or to a file. */
export const setSecret = (repo: string, name: string, value: string) => gh(["secret", "set", name, "--repo", repo], value);

/** Puts the files on a fresh vera-setup branch (vera-setup-2… when that's taken) and returns its name. */
export function pushFiles(s: TeamState, files: { path: string; text: string }[]): string {
  const base = gh(["api", `repos/${s.repo}/git/ref/heads/${encodeURIComponent(s.defaultBranch)}`, "--jq", ".object.sha"]);
  let branch = BRANCH;
  for (let n = 2; ; n++) {
    try {
      gh(["api", "-X", "POST", `repos/${s.repo}/git/refs`, "-f", `ref=refs/heads/${branch}`, "-f", `sha=${base}`]);
      break;
    } catch (e) {
      if (n > 9 || !/already exists/i.test((e as Error).message)) throw e;
      branch = `${BRANCH}-${n}`;
    }
  }
  try {
    for (const f of files) {
      const existing = fileOn(s.repo, f.path, branch);
      gh(["api", "-X", "PUT", `repos/${s.repo}/contents/${f.path}`, "-f", `message=Vera: ${existing ? "update" : "add"} ${f.path}`, "-f", `content=${Buffer.from(f.text).toString("base64")}`, "-f", `branch=${branch}`, ...(existing ? ["-f", `sha=${existing.sha}`] : [])]);
    }
  } catch (e) {
    // Don't leave a half-made branch on the team's repo.
    try {
      gh(["api", "-X", "DELETE", `repos/${s.repo}/git/refs/heads/${branch}`]);
    } catch {
      throw new Error(`${(e as Error).message} (the ${branch} branch it made is still there: delete it before trying again)`);
    }
    throw e;
  }
  return branch;
}

export const PR_BODY = (s: TeamState) => `Adds [Vera](https://github.com/ndelias/vera): on each pull request it posts the few spots that need a person as threads on their lines, a walkthrough of every change, design threads with before-and-after screenshots, and a sign-off check. It runs in this repo's workflow on the repo's own Anthropic key, never runs the code, and never blocks a merge.

- \`${WORKFLOW_PATH}\`: ${s.workflow === "update" ? "moved to" : "runs"} ${pinLabel(s.pin)}, ${byCommit(s.pin) ? "pinned by commit" : "pinned by its release tag (setup couldn't read the tag's commit; pin the commit for a fixed version)"}.${s.noToken ? "\n  It has no top-level `permissions:` block, so `id-token: write` wasn't added: until the job's permissions include it, Vera's comments come from github-actions instead of Vera." : `\n  \`id-token: write\` lets the job ask GitHub for a short-lived token that proves it's this repo's workflow. Vera trades it for a token from the Vera Agents app, scoped to this repo and good for an hour, so its comments come from Vera. Only that GitHub-signed token goes to Vera's token service; the code and the Anthropic key stay in the run.`}${s.starter ? `\n- \`.vera.yml\`: @${s.login} leads; add the team's people and areas as it grows.` : ""}

**After merging:** install [Vera Agents](${APP_INSTALL}) on this repo, so Vera's comments come from Vera.

Set up with \`npx vera-agents setup --team\`.`;

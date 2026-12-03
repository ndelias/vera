// `vera screens` (screens.ts takes them): screenshots for a pull request's design call, once its
// preview is ready. The review takes them too when the preview finished first. Moved out of
// main.ts unchanged (3 Dec 2026).

import { MARKER, withSection } from "../markdown.ts";
import { readBrief } from "../people.ts";
import { sealFor, type Seal } from "../sealed.ts";
import { ConfigError, screensConfig, type Screens } from "@vera/rules";
import { client as github, parsePullUrl, type Deployed, type Pull, type PullRef } from "@vera/tools/github";
import { BRANCH, designScreens, folderFor, type Taken } from "../screens.ts";
import { withShots } from "../design.ts";
import { args, flag, optional, WARN } from "../cli.ts";

/** `/vera phone` on the pull request, from someone who can write to the repo. */
export const PHONE = /^\s*\/vera\s+phone\b/im;

/** The screenshots section for a pull request's design call (screens.ts), or null when there's
 * no design call, no finished preview of its latest commit, or no way to take them here. */
export async function screensFor(gh: ReturnType<typeof github>, pull: Pull, body: string, seal: Seal, apiKey: string, preview?: Deployed): Promise<Taken | null> {
  const { ref } = pull;
  const repo = { owner: ref.owner, repo: ref.repo };
  // Deployments and the screenshots branch go through the workflow's own token (VERA_REPO_TOKEN,
  // github.token in the Action), so a GitHub App that posts Vera's comments needs no new permissions.
  const repoToken = optional("VERA_REPO_TOKEN");
  const store = repoToken ? github(repoToken) : gh;
  const brief = readBrief(body, seal);
  const design = brief?.design;
  if (!design) {
    console.log(`No design call on #${ref.number}, so no screenshots.`);
    return null;
  }
  const at = preview ?? (await store.preview(repo, pull.headSha).catch(() => null));
  if (!at || at.sha !== pull.headSha) {
    console.log(`No finished preview of ${pull.headSha.slice(0, 7)} yet: the screenshots come when its host reports one.`);
    return null;
  }
  const [files, comments, live] = await Promise.all([store.ownershipFiles(ref, pull.baseRef), gh.comments(ref), store.live(repo, at).catch(() => null)]);
  let config: Screens;
  try {
    config = screensConfig(files.veraYml);
  } catch (e) {
    if (!(e instanceof ConfigError)) throw e;
    console.log(`${WARN}.vera.yml: ${e.message}. Screenshots use the defaults until it's fixed.`);
    config = screensConfig(null);
  }
  const folder = folderFor(ref.number);
  return designScreens({
    pull, design, preview: at, live: live && live.url !== at.url ? live : null, config,
    ...(brief.designs?.length ? { designs: brief.designs } : {}), ...(brief.phone ? { phone: true } : {}),
    phoneAsked: comments.some((c) => c.trusted && PHONE.test(c.body)),
    apiKey, model: flag("--model", "claude-sonnet-5-5"),
    ...(optional("VERCEL_AUTOMATION_BYPASS_SECRET") ? { bypass: optional("VERCEL_AUTOMATION_BYPASS_SECRET")! } : {}),
    save: async (f) => {
      const commit = await store.save(repo, BRANCH, folder, f, `Screenshots for #${ref.number} (${pull.headSha.slice(0, 7)})`);
      return (name) => `https://github.com/${ref.owner}/${ref.repo}/blob/${commit}/${folder}/${name}?raw=true`;
    },
    log: (line) => console.log(line),
  });
}

/** Puts the screenshots in Vera's comment as it is now, so a sign-off saved while they were
 * being taken isn't lost, and each design change's in its thread. */
export async function putScreens(gh: ReturnType<typeof github>, ref: PullRef, taken: Taken): Promise<void> {
  const now = (await gh.comments(ref)).find((c) => c.body.includes(MARKER));
  const body = now && withSection(now.body, "screens", taken.section);
  if (body && body !== now.body) console.log(`Screenshots added: ${await gh.comment(ref, body, MARKER)}`);
  // By thread, not by position: a push while they were being taken may have changed the list.
  if (!taken.threads.length) return;
  const lines = await gh.lineComments(ref).catch(() => []);
  for (const { thread, shots } of taken.threads) {
    const root = lines.find((c) => c.id === thread);
    if (!root) continue;
    const next = withShots(root.body, shots);
    if (next !== root.body) await gh.editLine(ref, root.id, next).catch((e) => console.log(`${WARN}A design thread's screenshots weren't added: ${(e as Error).message}`));
  }
}

/** Saving needs `contents: write`; say so plainly rather than as GitHub's 403. */
export const screensWarning = (e: unknown) => console.log(`${WARN}No screenshots: ${(e as Error).message}${/403|404/.test((e as Error).message) ? " Screenshots are saved on a vera-screens branch, so the workflow needs contents: write (see SETUP.md)." : ""}`);

/** `vera screens`: screenshots for a design call once the preview is ready (the Action runs it). */
export async function runScreens(): Promise<void> {
  const apiKey = optional("ANTHROPIC_API_KEY");
  if (!apiKey) {
    console.log(`${WARN}Without the repo's ANTHROPIC_API_KEY, Vera can't read its comment's records, so no screenshots.`);
    process.exit(0);
  }
  if (/^prod/i.test(flag("--environment", ""))) {
    console.log("A production deployment, not a preview: nothing to photograph.");
    process.exit(0);
  }
  try {
    const gh = github(optional("GITHUB_TOKEN"));
    const sha = flag("--sha", "");
    let refs: PullRef[];
    if (args[1] === "--sha") {
      const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? flag("--repo", "")).split("/");
      if (!owner || !repo || !/^[0-9a-f]{7,40}$/.test(sha)) throw new Error("--sha needs a commit, and GITHUB_REPOSITORY (or --repo owner/name)");
      refs = (await (optional("VERA_REPO_TOKEN") ? github(optional("VERA_REPO_TOKEN")) : gh).pullsFor({ owner, repo }, sha)).map((number) => ({ owner, repo, number, url: `https://github.com/${owner}/${repo}/pull/${number}` }));
      if (!refs.length) console.log(`No open pull request has ${sha.slice(0, 7)} as its latest commit, so no screenshots.`);
    } else refs = [parsePullUrl(args[1]!)];
    const url = flag("--preview", "");
    const id = Number(flag("--comment-id", ""));
    for (const ref of refs) {
      const [pull, comments] = await Promise.all([gh.pull(ref), gh.comments(ref)]);
      // A /vera phone from someone who can't write to the repo gets a 😕 and nothing more: it
      // never makes Vera spend on the team's key.
      const asked = id ? comments.find((c) => c.id === id && PHONE.test(c.body)) : undefined;
      if (id && !asked?.trusted) {
        if (asked) await gh.react(ref, asked.id, "confused").catch(() => {});
        console.log("That /vera phone came from someone who can't write to the repo (or wasn't found), so no screenshots.");
        continue;
      }
      const vera = comments.find((c) => c.body.includes(MARKER));
      if (!vera) {
        console.log(`Vera hasn't reviewed #${ref.number} yet: its review takes the screenshots when it's done.`);
        continue;
      }
      const preview = sha && /^https:\/\//.test(url) ? { url, environment: flag("--environment", ""), sha, at: "" } : undefined;
      const seal = sealFor(apiKey, ref);
      const taken = await screensFor(gh, pull, vera.body, seal, apiKey, preview).catch((e) => (screensWarning(e), null));
      if (taken) await putScreens(gh, ref, taken);
      // A 👍 tells whoever asked for phone screenshots that Vera read it.
      if (asked) await gh.react(ref, asked.id, "+1").catch(() => {});
    }
  } catch (e) {
    console.error(`vera: ${(e as Error).message}`);
    process.exit(1);
  }
  process.exit(0);
}

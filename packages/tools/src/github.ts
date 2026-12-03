// GitHub access for one pull request: what it changes, its commits, reviews
// and comments, and the repo's ownership files. Reading needs no token
// (GitHub allows 60 requests an hour without one); Vera's only writes are
// its own comment, its sign-off check, a reaction to sign-off comments,
// (from the Slack server) a sign-off someone made in Slack, and screenshots
// for design calls on a branch of their own (vera-screens).

const API = "https://api.github.com";

export type PullRef = { owner: string; repo: string; number: number; url: string };
export type PullFile = { path: string; status: string; additions: number; deletions: number; patch?: string;
  /** A renamed file's name before. */
  previous?: string };
export type Pull = {
  ref: PullRef;
  title: string;
  body: string;
  baseRef: string;
  headSha: string;
  /** The base branch's commit the pull request is compared with, and the repo its head is in
   * (a fork's, for a pull request from a fork): where before and after files are read. */
  baseSha?: string;
  headRepo?: string;
  author: string;
  files: PullFile[];
  commitMessages: string[];
};

export type PullReview = { id: number; who: string; state: string; body: string; trusted: boolean; at: string };
export type Comment = { id: number; who: string; body: string; trusted: boolean; at: string };
export type Check = { conclusion: "success" | "neutral" | "failure"; title: string; summary: string };
/** A comment on a pull request's code. `line` is null once a push has moved the code it was on. */
export type LineComment = { id: number; who: string; body: string; path: string; line: number | null; replyTo: number | null; trusted: boolean; at: string; url: string;
  /** The first line, when the comment covers more than one. */
  start?: number | null;
  /** On the whole file rather than on lines (GitHub's "Comment on file"): `line` is null, as when outdated. */
  onFile?: boolean };
/** A new comment on lines of the latest version of a file (`start` for more than one line). */
export type NewLineComment = { path: string; line: number; start?: number; body: string };

/** A deployment's address, as the host (Vercel, Netlify…) reported it to GitHub. */
export type Deployed = { url: string; environment: string; sha: string; at: string };
/** A file to save on the screenshots branch. */
export type SavedFile = { name: string; data: Buffer };

export class GitHubError extends Error {}

// Owners, members and collaborators can write to the repo; anyone else can only comment.
const TRUSTED = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

export function parsePullUrl(url: string): PullRef {
  const m = /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/.exec(url.trim());
  if (!m) throw new GitHubError(`Not a GitHub pull request link: ${url}. Expected https://github.com/<owner>/<repo>/pull/<number>.`);
  return { owner: m[1]!, repo: m[2]!, number: Number(m[3]), url: url.trim() };
}

/** Each call reports what it fetched and how long it took, for the trace. */
export type OnCall = (call: { tool: string; input: unknown; ok: boolean; latencyMs: number; summary: string; error?: string }) => void;

/** What client() returns: GitHub, as Vera's commands use it. */
export type GitHub = ReturnType<typeof client>;

export function client(token: string | undefined, onCall: OnCall = () => {}) {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "vera-review", "X-GitHub-Api-Version": "2022-11-28" };
  if (token) headers.Authorization = `Bearer ${token}`;

  async function get<T>(tool: string, path: string, summarize: (v: T) => string, allow404 = false): Promise<T | null> {
    const t0 = Date.now();
    const res = await fetch(`${API}${path}`, { headers });
    if (res.status === 404 && allow404) {
      onCall({ tool, input: path, ok: true, latencyMs: Date.now() - t0, summary: "not found" });
      return null;
    }
    if (!res.ok) {
      const login = "log in with gh (gh auth login), or set GITHUB_TOKEN";
      const why = res.status === 404 ? (token ? " It doesn't exist, or this GitHub login can't see it." : ` It doesn't exist, or it's private: for private repos, ${login}.`)
        : res.status === 401 ? " GitHub didn't accept the token: it may have expired."
        : (res.status === 403 || res.status === 429) && res.headers.get("x-ratelimit-remaining") === "0" ? (token ? " This login's hourly GitHub limit is used up; try again later." : ` GitHub's limit of 60 requests an hour without a login is used up: ${login}.`)
        : res.status === 403 || res.status === 429 ? (token ? " This GitHub login may not have access to it." : ` GitHub's rate limit may be used up: ${login}.`)
        : "";
      const error = `GitHub ${res.status} for ${path}.${why}`;
      onCall({ tool, input: path, ok: false, latencyMs: Date.now() - t0, summary: "failed", error });
      throw new GitHubError(error);
    }
    const value = (await res.json()) as T;
    onCall({ tool, input: path, ok: true, latencyMs: Date.now() - t0, summary: summarize(value) });
    return value;
  }

  async function send(tool: string, method: string, path: string, body: unknown, what: string): Promise<unknown> {
    if (!token) throw new GitHubError(`${what} needs GITHUB_TOKEN (a token that can write to the repo).`);
    const t0 = Date.now();
    const res = await fetch(`${API}${path}`, { method, headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    onCall({ tool, input: path, ok: res.ok, latencyMs: Date.now() - t0, summary: res.ok ? "done" : "failed", ...(res.ok ? {} : { error: `GitHub ${res.status}` }) });
    if (!res.ok) throw new GitHubError(`GitHub ${res.status}: ${what} failed. The token may not be allowed to do this on the repo.`);
    return res.json();
  }

  async function all<T>(tool: string, path: string): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= 30; page++) {
      const batch = (await get<T[]>(tool, `${path}${path.includes("?") ? "&" : "?"}per_page=100&page=${page}`, (b) => `${b.length} items`))!;
      out.push(...batch);
      if (batch.length < 100) break;
    }
    return out;
  }

  async function comments(ref: PullRef): Promise<Comment[]> {
    const raw = await all<{ id: number; user: { login: string } | null; body: string | null; author_association: string; created_at: string }>(
      "github.comments", `/repos/${ref.owner}/${ref.repo}/issues/${ref.number}/comments`);
    return raw.map((c) => ({ id: c.id, who: c.user?.login ?? "ghost", body: c.body ?? "", trusted: TRUSTED.has(c.author_association), at: c.created_at }));
  }

  async function text(tool: string, path: string, ref: string): Promise<string | null> {
    const file = await get<{ content?: string; encoding?: string }>(tool, `${path}?ref=${encodeURIComponent(ref)}`, (f) => (f.content ? "found" : "empty"), true);
    return file?.content && file.encoding === "base64" ? Buffer.from(file.content, "base64").toString("utf8") : null;
  }

  /** Deployments the host reported, newest first, each with its latest status when that's a success. */
  async function deployed(repo: { owner: string; repo: string }, query: string, want: (d: { environment: string; production_environment?: boolean }) => boolean): Promise<Deployed[]> {
    const base = `/repos/${repo.owner}/${repo.repo}/deployments`;
    const list = (await get<{ id: number; sha: string; environment: string; production_environment?: boolean; created_at: string }[]>("github.deployments", `${base}?per_page=30${query}`, (d) => `${d.length} deployments`))!;
    const out: Deployed[] = [];
    for (const d of list.filter(want).slice(0, 10)) {
      const [st] = (await get<{ state: string; environment_url?: string }[]>("github.deployment-status", `${base}/${d.id}/statuses?per_page=1`, (x) => x[0]?.state ?? "none"))!;
      if (st?.state === "success" && st.environment_url && /^https:\/\//.test(st.environment_url)) out.push({ url: st.environment_url, environment: d.environment, sha: d.sha, at: d.created_at });
    }
    return out;
  }
  const production = (d: { environment: string; production_environment?: boolean }) => d.production_environment === true || /^prod/i.test(d.environment);

  return {
    /** The preview of a commit that finished building, from the deployments its host reported. */
    async preview(repo: { owner: string; repo: string }, sha: string): Promise<Deployed | null> {
      return (await deployed(repo, `&sha=${sha}`, (d) => !production(d)))[0] ?? null;
    },

    /** The live site: the newest production deployment that finished, of the same project as
     * `preview` when a repo has several (Vercel names them "Preview – web", "Production – web"). */
    async live(repo: { owner: string; repo: string }, preview?: Deployed): Promise<Deployed | null> {
      const project = (env: string) => env.split(/\s+[–-]\s+/)[1]?.trim().toLowerCase() ?? "";
      const want = preview ? project(preview.environment) : "";
      return (await deployed(repo, "", (d) => production(d) && project(d.environment) === want))[0] ?? null;
    },

    /** The open pull requests a commit is the head of (a preview names its commit, not its pull request). */
    async pullsFor(repo: { owner: string; repo: string }, sha: string): Promise<number[]> {
      const raw = (await get<{ number: number; state: string; head: { sha: string } }[]>("github.commit-pulls", `/repos/${repo.owner}/${repo.repo}/commits/${sha}/pulls`, (p) => `${p.length} pull requests`))!;
      return raw.filter((p) => p.state === "open" && p.head.sha === sha).map((p) => p.number);
    },

    /** Saves files in one folder of a branch of their own, replacing what the folder held, and
     * keeps the newest `keep` folders (by pull request number). Never rewrites the branch's
     * history: each save is a new commit on top. Returns that commit, for links that don't move.
     * Needs `contents: write`. */
    async save(repo: { owner: string; repo: string }, branch: string, folder: string, files: SavedFile[], message: string, keep = 50): Promise<string> {
      const git = `/repos/${repo.owner}/${repo.repo}/git`;
      for (let attempt = 0; ; attempt++) {
        const head = await get<{ object: { sha: string } }>("github.ref", `${git}/ref/heads/${branch}`, (r) => r.object.sha.slice(0, 7), true);
        const parent = head ? (await get<{ tree: { sha: string } }>("github.commit", `${git}/commits/${head.object.sha}`, () => "found"))! : null;
        const top = parent ? (await get<{ tree: { path: string; type: string }[] }>("github.tree", `${git}/trees/${parent.tree.sha}`, (t) => `${t.tree.length} entries`))!.tree : [];
        const blobs = await Promise.all(files.map(async (f) => ({ path: f.name, mode: "100644", type: "blob",
          sha: ((await send("github.blob", "POST", `${git}/blobs`, { content: f.data.toString("base64"), encoding: "base64" }, "Saving a screenshot")) as { sha: string }).sha })));
        const sub = (await send("github.tree.create", "POST", `${git}/trees`, { tree: blobs }, "Saving the screenshots") as { sha: string }).sha;
        const num = (p: string) => Number(/(\d+)$/.exec(p)?.[1] ?? 0);
        const older = top.filter((e) => e.type === "tree" && e.path !== folder).sort((a, b) => num(b.path) - num(a.path)).slice(Math.max(0, keep - 1));
        const entries = [{ path: folder, mode: "040000", type: "tree", sha: sub }, ...older.map((e) => ({ path: e.path, mode: "040000", type: "tree", sha: null }))];
        const tree = (await send("github.tree.create", "POST", `${git}/trees`, { ...(parent ? { base_tree: parent.tree.sha } : {}), tree: entries }, "Saving the screenshots") as { sha: string }).sha;
        const commit = (await send("github.commit.create", "POST", `${git}/commits`, { message, tree, parents: head ? [head.object.sha] : [] }, "Saving the screenshots") as { sha: string }).sha;
        // Another run may have saved in between: start again from its commit, once.
        const moved = head
          ? await send("github.ref.update", "PATCH", `${git}/refs/heads/${branch}`, { sha: commit, force: false }, "Saving the screenshots").then(() => true, (e) => { if (attempt) throw e; return false; })
          : await send("github.ref.create", "POST", `${git}/refs`, { ref: `refs/heads/${branch}`, sha: commit }, "Creating the screenshots branch").then(() => true, (e) => { if (attempt) throw e; return false; });
        if (moved) return commit;
      }
    },

    async pull(ref: PullRef): Promise<Pull> {
      const base = `/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}`;
      const pr = (await get<{ title: string; body: string | null; base: { ref: string; sha: string }; head: { sha: string; repo: { full_name: string } | null }; user: { login: string } }>("github.pull", base, (p) => p.title))!;
      const files = (await all<{ filename: string; status: string; additions: number; deletions: number; patch?: string; previous_filename?: string }>("github.files", `${base}/files`))
        .map((f) => ({ path: f.filename, status: f.status, additions: f.additions, deletions: f.deletions, ...(f.patch ? { patch: f.patch } : {}), ...(f.previous_filename ? { previous: f.previous_filename } : {}) }));
      const commits = (await get<{ commit: { message: string } }[]>("github.commits", `${base}/commits?per_page=100`, (c) => `${c.length} commits`))!;
      return { ref, title: pr.title, body: pr.body ?? "", baseRef: pr.base.ref, headSha: pr.head.sha, baseSha: pr.base.sha, ...(pr.head.repo ? { headRepo: pr.head.repo.full_name } : {}), author: pr.user.login, files, commitMessages: commits.map((c) => c.commit.message) };
    },

    comments,

    /** Where the pull request's branch left its base: the commit GitHub's "Files changed" compares
     * with. Null when GitHub can't say (the base sha is used instead). */
    async mergeBase(ref: PullRef, base: string, head: string): Promise<string | null> {
      const c = await get<{ merge_base_commit?: { sha?: string } }>("github.compare", `/repos/${ref.owner}/${ref.repo}/compare/${base}...${head}?per_page=1`, () => "compared", true).catch(() => null);
      return c?.merge_base_commit?.sha ?? null;
    },

    /** Submitted reviews, oldest first. */
    async reviews(ref: PullRef): Promise<PullReview[]> {
      const raw = await all<{ id: number; user: { login: string } | null; state: string; body: string | null; author_association: string; submitted_at?: string }>("github.reviews", `/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/reviews`);
      return raw.map((r) => ({ id: r.id, who: r.user?.login ?? "ghost", state: r.state, body: r.body ?? "", trusted: TRUSTED.has(r.author_association), at: r.submitted_at ?? "" }));
    },

    /** Posts Vera's comment on the PR, or updates the one it posted before
     * (found by a hidden marker), so a PR never collects a pile of them.
     * Needs a token that can write to the repo. */
    async comment(ref: PullRef, body: string, marker: string): Promise<string> {
      const base = `/repos/${ref.owner}/${ref.repo}/issues`;
      const existing = (await comments(ref)).find((c) => c.body.includes(marker));
      const posted = existing
        ? await send("github.comment.update", "PATCH", `${base}/comments/${existing.id}`, { body }, "Updating Vera's comment")
        : await send("github.comment.create", "POST", `${base}/${ref.number}/comments`, { body }, "Posting Vera's comment");
      return (posted as { html_url: string }).html_url;
    },

    /** Posts a new comment. The Slack server uses it for a sign-off made in
     * Slack: a new one, since the workflow only runs on new comments. */
    async post(ref: PullRef, body: string): Promise<string> {
      const posted = await send("github.comment.create", "POST", `/repos/${ref.owner}/${ref.repo}/issues/${ref.number}/comments`, { body }, "Posting the sign-off");
      return (posted as { html_url: string }).html_url;
    },

    /** Creates the named check on a commit, or updates the one already
     * there, so a commit shows one "Vera: sign-off" however often it runs.
     * Needs `checks: write`. */
    async check(ref: PullRef, sha: string, name: string, c: Check): Promise<string> {
      const base = `/repos/${ref.owner}/${ref.repo}`;
      const runs = (await get<{ check_runs: { id: number; name: string }[] }>("github.checks", `${base}/commits/${sha}/check-runs?check_name=${encodeURIComponent(name)}`, (r) => `${r.check_runs.length} runs`))!.check_runs;
      const body = { name, status: "completed", conclusion: c.conclusion, output: { title: c.title, summary: c.summary } };
      // A check another app made (say, before Vera posted as its own GitHub App) can't be
      // updated by this one, so a new one is made instead.
      const create = () => send("github.check.create", "POST", `${base}/check-runs`, { ...body, head_sha: sha }, `Creating the ${name} check`);
      const done = runs[0]
        ? await send("github.check.update", "PATCH", `${base}/check-runs/${runs[0].id}`, body, `Updating the ${name} check`).catch(create)
        : await create();
      return (done as { html_url: string }).html_url;
    },

    /** Comments on the code, oldest first: threads and their replies. */
    async lineComments(ref: PullRef): Promise<LineComment[]> {
      const raw = await all<{ id: number; user: { login: string } | null; body: string | null; path: string; line: number | null; start_line?: number | null; in_reply_to_id?: number; subject_type?: string; author_association: string; created_at: string; html_url: string }>(
        "github.line-comments", `/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/comments`);
      return raw.map((c) => ({ id: c.id, who: c.user?.login ?? "ghost", body: c.body ?? "", path: c.path, line: c.line, start: c.start_line ?? null, ...(c.subject_type === "file" ? { onFile: true } : {}), replyTo: c.in_reply_to_id ?? null, trusted: TRUSTED.has(c.author_association), at: c.created_at, url: c.html_url }));
    },

    /** Starts threads on lines of the given commit, as one review that only comments. */
    async startThreads(ref: PullRef, sha: string, threads: NewLineComment[]): Promise<void> {
      if (!threads.length) return;
      const comments = threads.map((t) => ({ path: t.path, line: t.line, side: "RIGHT", body: t.body, ...(t.start && t.start < t.line ? { start_line: t.start, start_side: "RIGHT" } : {}) }));
      await send("github.review.create", "POST", `/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/reviews`, { commit_id: sha, event: "COMMENT", body: "", comments }, "Posting Vera's spots on the code");
    },

    /** Replies in a thread on the code. */
    async reply(ref: PullRef, commentId: number, body: string): Promise<void> {
      await send("github.reply", "POST", `/repos/${ref.owner}/${ref.repo}/pulls/${ref.number}/comments/${commentId}/replies`, { body }, "Replying in the thread");
    },

    /** Reacts to a comment on the code. */
    async reactLine(ref: PullRef, commentId: number, content: "+1" | "eyes" | "confused"): Promise<void> {
      await send("github.react", "POST", `/repos/${ref.owner}/${ref.repo}/pulls/comments/${commentId}/reactions`, { content }, "Reacting to the reply");
    },

    /** Rewrites one of Vera's own comments on the code (a thread's first comment). */
    async editLine(ref: PullRef, commentId: number, body: string): Promise<void> {
      await send("github.line-comment.edit", "PATCH", `/repos/${ref.owner}/${ref.repo}/pulls/comments/${commentId}`, { body }, "Updating Vera's thread");
    },

    /** The reactions on a comment on the code, with who added each. */
    async lineReactions(ref: PullRef, commentId: number): Promise<{ content: string; who: string }[]> {
      const raw = await all<{ content: string; user: { login: string } | null }>("github.line-reactions", `/repos/${ref.owner}/${ref.repo}/pulls/comments/${commentId}/reactions`);
      return raw.map((r) => ({ content: r.content, who: r.user?.login ?? "ghost" }));
    },

    /** Reacts to a comment, so the person who wrote it sees Vera read it. */
    async react(ref: PullRef, commentId: number, content: "+1" | "confused"): Promise<void> {
      await send("github.react", "POST", `/repos/${ref.owner}/${ref.repo}/issues/comments/${commentId}/reactions`, { content }, "Reacting to the comment");
    },

    /** `.vera.yml` and CODEOWNERS as they are on the branch the PR merges into. */
    async ownershipFiles(ref: PullRef, baseRef: string): Promise<{ veraYml: string | null; codeowners: string | null }> {
      const contents = `/repos/${ref.owner}/${ref.repo}/contents`;
      const veraYml = await text("github.file", `${contents}/.vera.yml`, baseRef);
      let codeowners: string | null = null;
      for (const p of [".github/CODEOWNERS", "CODEOWNERS", "docs/CODEOWNERS"]) {
        codeowners = await text("github.file", `${contents}/${p}`, baseRef);
        if (codeowners) break;
      }
      return { veraYml, codeowners };
    },
  };
}

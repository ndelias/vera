# Developing Vera

## Running the command from source

Reviews one GitHub pull request: what it does, who should be asked, the
spots an engineer should verify, and a walkthrough of every change. Runs on
your own Anthropic API key (a few cents to about 50 cents a review on Claude Sonnet 5.5,
depending on the PR's size): the PR's title, file list and diff go to
Anthropic's API under that key, and the PR is read from GitHub. Nothing is
sent anywhere else.

```bash
npm install
echo "ANTHROPIC_API_KEY=sk-ant-..." >> .env     # your key; .env is gitignored
npm run vera -- review https://github.com/owner/repo/pull/123
```

It reads who owns what from the repo's `.vera.yml`, or its `CODEOWNERS`
when there's no `.vera.yml`. To try a `.vera.yml` before committing one:
`--config path/to/vera.yml` (see [`examples/vera.yml`](../examples/vera.yml)).
Without either, it names the areas but no people. Set `GITHUB_TOKEN` to go
past GitHub's 60 requests an hour. Each run writes a trace (every step,
model call, cost and time) to `~/.config/vera/runs/` (`--out` picks another
folder). Add `--markdown` to print the
review as a GitHub comment, or `--comment` to post it on the PR (it updates
Vera's earlier comment rather than adding another; needs a `GITHUB_TOKEN`
that can write to the repo).

## The research pipeline and the website

```bash
python3 research/pipeline/collect_hn.py research/studies/01-discovery/queries-r1.json
python3 research/pipeline/collect_hn.py research/studies/01-discovery/queries-r2.json
python3 research/pipeline/check_matches.py
python3 research/pipeline/load_study.py
npm install                 # whole workspace (apps/* and packages/*)
npm run dev -w panel        # the website, http://localhost:3100
npm run build -w panel      # static export into apps/panel/out
npm run preview -w panel    # serve that export, http://localhost:3200
npm run ci                  # typecheck + tests (CI also builds the site)
```

Secrets (an Anthropic API key, later) go in `.env` at the repo root, which
is gitignored. Code reads them through `secret()` in `@vera/core`, which
never prints a value. Anything that looks like a credential is redacted
before it reaches a trace.

The database (`research/data/research.sqlite`) is rebuilt by the scripts and isn't committed.

The website doesn't read it. `python3 research/pipeline/export_site.py` writes
a publishable snapshot: every count the pages show, short excerpts (with
links) only for the 2,480 posts that were read or coded, and no merge request
titles or URLs. Its compressed copy, `apps/panel/data/site.sqlite.gz` (9 MB),
is committed and unpacked before each dev run and build.

### Deploying the website

The site is fully static, so any static host works. On Vercel: import the
repo, set the root directory to `apps/panel`, keep the Next.js preset.

## Project layout

The research that chose the problem is in `research/findings/08-decision.md`, and the order from here in [`BUILD-PLAN.md`](../BUILD-PLAN.md). "Blast Radius" was the working name for the original idea, which the data ruled out.

- `research/PLAN.md`: the claims we're testing, the data sources, the methods
- `research/studies/`: one folder per study (scripts and notes)
- `research/data/`: processed datasets (raw downloads in `data/raw/` are gitignored)
- `research/findings/`: write-ups and charts, one per study
- `research/pipeline/`: collection, cleaning and coding scripts (Python, standard library only)
- `apps/panel/`: Vera's website (product, the case, the evidence), a static Next.js export built from a research snapshot
- `packages/core/`: Vera's core. So far: the trace format, cost per call, redaction, secrets
- `packages/agents/`, `packages/rules/`, `packages/tools/`, `packages/cli/`: the agents, the rules that decide who signs off, GitHub, and the command
- `apps/slack/`: the optional Slack server
- `skills/vera-review/`: the Claude Code skill; `npm/`: the `vera-agents` package

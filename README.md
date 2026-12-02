<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/panel/public/brand/vera-lockup-on-dark.png">
  <img src="apps/panel/public/brand/vera-lockup.png" alt="Vera" height="56">
</picture>

### Brings reviewers the parts of a pull request that matter, so AI-written code ships faster.

[![Release](https://img.shields.io/github/v/release/ndelias/vera?include_prereleases&style=flat-square&label=release)](https://github.com/ndelias/vera/releases)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-0b0b0b?style=flat-square)](LICENSE)
[![GitHub Action](https://img.shields.io/badge/GitHub%20Action-ready-2088FF?style=flat-square&logo=githubactions&logoColor=white)](SETUP.md)
[![Claude Code skill](https://img.shields.io/badge/Claude%20Code-skill-c9f23c?style=flat-square)](skills/vera-review/SKILL.md)

**[Website](https://vera-agent.vercel.app) · [Showcase](https://vera-agent.vercel.app/showcase) · [Demo](https://vera-agent.vercel.app/demo) · [5-minute setup](SETUP.md)**

</div>

AI doubled the code in every change, and review didn't get faster. Vera reads each pull request and organizes it around what needs a person:

- **The spots that need a person.** The 3 to 5 places most likely to hide a bug or a product decision, each a thread on its exact lines, for whoever owns that code.
- **A walkthrough of everything else.** Every change in reading order, a sentence or two each, marked Verify, Skim or Cleared, with the reason anything is safe to skip.
- **Answers and sign-off in the thread.** Reply **ok**, ask a question (Vera answers from the whole change), suggest a change, or **skip:** a spot that doesn't need you. Comment **verify:** on a line Vera missed and it looks into it first. Ok on all of yours is your sign-off.

<p align="center">
  <img src="docs/assets/vera-comment.png" alt="Vera's comment on a pull request: what the change does, five spots to verify linked to their lines, and who signs off" width="720">
</p>

<p align="center"><sub>Vera's comment on one of its own pull requests. Each spot is also a thread on its lines.</sub></p>

## Try it

**On any pull request, in one command** (your own [Anthropic key](https://console.anthropic.com), a few cents a review):

```bash
ANTHROPIC_API_KEY=... npx -y vera-agents review https://github.com/owner/repo/pull/123
```

**In Claude Code, in one line:** `npx vera-agents setup` adds the [Vera skill](skills/vera-review) (it shows what and where, and asks first). Then ask *"review the pull request for my branch"*, or give it a link.

**For your team:** the GitHub Action posts each spot as a thread on its lines, a walkthrough, a design thread with before-and-after screenshots for each design change, and a sign-off check, on every pull request. **[Set it up in 5 minutes](SETUP.md)**, with Slack as an option.

## See it on real pull requests

| | Pull request | What Vera flagged first |
|---|---|---|
| **next.js** | [#102597](https://github.com/vercel/next.js/pull/102597) Let coding agents run `next upgrade --ci` | A coding agent now opens a setup pull request with no confirmation |
| **react** | [#38278](https://github.com/react/react/pull/38278) Don't outline `'use no memo'` functions | The early `continue` skips everything after it in the loop for opted-out functions |
| **vscode** | [#351341](https://github.com/microsoft/vscode/pull/351341) Expand plugin root paths for a remote's OS | Converting paths between operating systems by string, which may break on Windows drive letters |
| **deno** | [#37128](https://github.com/denoland/deno/pull/37128) Match coverage filters against decoded paths | A filter now matches either the raw or the decoded path, so exclude can hit paths it shouldn't |

Each took about 7 seconds and a few cents. **[See them in full](https://vera-agent.vercel.app/showcase)**, exactly as Vera wrote them.

## Built from research

The research chose the problem, not the other way round. I started with a different idea, which the data ranked last, then studied 78,276 public posts and 105,397 merge requests: AI doubled the code in each change while review didn't speed up. Before shipping, Vera was tested on 105 real pull requests from three large open-source projects. **[The case and the evidence](https://vera-agent.vercel.app/why)**.

Free and open source (Apache 2.0). It runs on your own key: Vera has no server of its own, and your code goes nowhere but Anthropic's API. Feedback is welcome: njdelias@gmail.com.

## The command line, from source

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
`--config path/to/vera.yml` (see [`examples/vera.yml`](examples/vera.yml)).
Without either, it names the areas but no people. Set `GITHUB_TOKEN` to go
past GitHub's 60 requests an hour. Each run writes a trace (every step,
model call, cost and time) to `.vera/runs/`. Add `--markdown` to print the
review as a GitHub comment, or `--comment` to post it on the PR (it updates
Vera's earlier comment rather than adding another; needs a `GITHUB_TOKEN`
that can write to the repo).

## Use it on your repo: the GitHub Action

**Setting it up for the first time? [`SETUP.md`](SETUP.md) does it in
5 minutes,** without Slack. What follows is the full reference.

Vera can review every pull request on your repo and keep one comment up to
date on each, with a **Vera: sign-off** check showing who has signed off. It
reads the PR through GitHub's API and never runs its code.

The comment has three parts:

- **What this change does,** in plain words.
- **Verify:** the 3–5 spots that most need a person's judgment, each
  posted as a thread on its lines. Reply ok (or ✓) when you've checked it, ask a
  question and Vera answers (or asks the author), or suggest a change with
  GitHub's suggestion button. ✓ on all of yours signs you off as engineer.
  A spot that doesn't need you: reply `skip:` and why, and Vera looks again
  before clearing it. Somewhere it missed: comment `verify:` and why on the
  line, and it becomes a spot for that file's owner. Every move is posted
  in its thread, tagging the author, and listed at the top of the comment.
  Designers get the design call, docs people the changed docs. With no
  designer named, the lead signs off on design when Vera is sure it's a
  design call; otherwise the call is shown to everyone, without a sign-off.
- **Walkthrough:** every change, grouped into steps in reading order, each
  with a short explanation and marked Verify (look closely), Skim, or
  Cleared (safe to skip, with the reason).

Who's asked and who has signed off sits above them, updated as people sign
off. **How Vera decided** is folded away below: the areas, the design call,
and the cost. Measured on 105 real pull requests, the spots and the
walkthrough together point to about 96% of what reviewers there caught, and
the walkthrough's explanations are at least 9 in 10 accurate, checked by a
model (`research/findings/12-skip.md`, `13-walkthrough.md`).

Before v0.9 this flow was opt-in. To keep the earlier one (understanding
questions answered where you sign off), give Vera `verify: false`.

**In Slack (optional):** with a Slack app's token, each person also gets
their part as a Slack message, kept up to date. With the small server in
`apps/slack`, they can also write back and ask Vera about the change, and
with a GitHub App for it, sign off and answer the questions from Slack.
Setup: [apps/slack](apps/slack/README.md).

The risk and sign-off squares are small images from Vera's site; if they
can't load, their text (High, Waiting) shows instead.

1. Add your Anthropic API key as a repository secret named
   `ANTHROPIC_API_KEY` (Settings → Secrets and variables → Actions).
2. Add `.github/workflows/vera.yml`:

```yaml
name: Vera review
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
concurrency:
  group: vera-${{ github.event_name == 'pull_request' && 'review' || github.event_name == 'deployment_status' && 'screens' || 'sign-off' }}-${{ github.event.pull_request.number || github.event.issue.number || github.event.deployment.sha }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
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
      - uses: ndelias/vera@v0.12.0
        with:
          anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
```

   **Upgrading?** Open pull requests keep running the version they started
   with until their next push; new ones use the new version right away.

   **Upgrading from v0.8.0 or earlier?** Those versions' instructions
   didn't have the `pull_request_review_comment` trigger, which brings
   replies in Vera's threads to it. Add it under `on:` and as the last line
   of the job's `if:`, as above. Without it, Vera never answers questions
   asked in a thread, and a ✓ only counts at the next push or review.
3. Optionally pin the exact commit instead of the tag, so what runs with
   your key can't change under you. Each release's notes give its commit.
4. Optionally add a `.vera.yml` naming your areas and people (see
   [`examples/vera.yml`](examples/vera.yml)); without it Vera uses CODEOWNERS.
5. Optionally, have Vera post under your team's own name and logo instead
   of "github-actions": make a GitHub App (Contents read; Pull requests,
   Issues and Checks read and write; webhook off), install it on the repo,
   save its ID as the variable `VERA_APP_ID` and a private key as the
   secret `VERA_APP_PRIVATE_KEY`, and add before Vera's step:

   ```yaml
   - id: app
     if: vars.VERA_APP_ID != ''
     continue-on-error: true
     uses: actions/create-github-app-token@v2
     with:
       app-id: ${{ vars.VERA_APP_ID }}
       private-key: ${{ secrets.VERA_APP_PRIVATE_KEY }}
   ```

   then give Vera `github-token: ${{ steps.app.outputs.token || github.token }}`.
   An app's posts start workflows, so skip the app's own: start the job's
   `if:` with `github.event.sender.login != 'your-app[bot]' &&` (if the same
   app posts Slack answers, see `.github/workflows/vera.yml` here). The app
   for Slack sign-off ([apps/slack](apps/slack/README.md)) can be the same one.

Pull requests from forks don't get secrets, so Vera skips them with a note.

### Signing off

Everyone Vera asks has to sign off, one way or the other:

- **Approve the pull request**, as usual. It signs off every role you were
  asked for.
- **Comment `/vera sign-off`**, which also works on your own pull requests
  (GitHub won't let you approve those). Name a role to sign off for just
  that one: `/vera sign-off design`. Vera reacts 👍 when it counted, 😕
  when you weren't asked for that role.
- **Answer the spots on the code.** ✓ on every spot Vera posted for you
  signs you off as engineer.
- **Press the buttons in Vera's Slack message**, when your team has set
  that up: ✓, ask, suggest a change, or not needed, for each spot. Vera posts them on
  the pull request for you.

Requesting changes takes your sign-off back.

Who was asked, the questions, the grades and the other things Vera keeps
between runs are hidden in its comment, and anyone with write access can
edit that comment. So Vera signs each of them with a key derived from your
`ANTHROPIC_API_KEY` and ignores any it didn't sign for that pull request.
Changing the key resets sign-off on open pull requests until their next
push. A sign-off or a spot answer from Slack counts only when it comes from
the Slack conversation Vera messaged that person in.

### Understanding checks (with `verify: false`)

In the earlier flow, when a change is likely AI-written, or its brief marks a place high risk,
Vera adds 1–3 questions for the engineer to its comment: questions only
someone who read the change could answer. Answer them where you sign off,
in your approval's text or under `/vera sign-off`, numbered:

```
/vera sign-off
1. It retries three times, then marks the job failed.
2. Only admins: the check is in the permissions middleware.
```

Vera grades each answer and the sign-off table shows the result, e.g.
"✓ signed off · understood 2 of 2". It records understanding; it doesn't
block the merge. What a good answer covers is kept in Vera's comment,
encrypted with a key derived from your `ANTHROPIC_API_KEY`, so only Vera's
own runs can read it. Grading an answer costs a fraction of a cent. The check turns green when
every role has signed off. Until then it's grey, not red: it's information
and doesn't block merging. These updates don't call the model, so they cost
nothing.

## Running it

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

### Deploying

The site is fully static, so any static host works. On Vercel: import the
repo, set the root directory to `apps/panel`, keep the Next.js preset.

## Project layout

The research that chose the problem is in `research/findings/08-decision.md`, and the order from here in [`BUILD-PLAN.md`](BUILD-PLAN.md). "Blast Radius" was the working name for the original idea, which the data ruled out.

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

## License

Vera's code is free and open source under the [Apache License 2.0](LICENSE):
use it, change it and share it, at work too. When the agents ship, they run
on your own Anthropic API key: you pay Anthropic for the model calls and
nothing to anyone else.

The research data isn't part of that license. The published snapshot
(`apps/panel/data/site.sqlite.gz`) holds counts and short, linked excerpts
from public posts, which stay under their sources' terms (Stack Exchange
content is CC BY-SA 4.0).

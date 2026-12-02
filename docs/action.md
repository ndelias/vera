# The GitHub Action in full

**Setting it up for the first time? [`SETUP.md`](../SETUP.md) does it in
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
- **Design threads:** with a design call, each design change (up to three)
  gets a thread on the lines that make it, for the designer, with that
  change's before-and-after screenshots once the preview is ready. ok in
  every design thread signs off design. See
  [Design threads and screenshots](../SETUP.md#design-threads-and-screenshots).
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
Setup: [apps/slack](../apps/slack/README.md).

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
  id-token: write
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
      - uses: ndelias/vera@v0.13.0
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
   [`examples/vera.yml`](../examples/vera.yml)); without it Vera uses CODEOWNERS.
5. **Vera Agents.** With the [Vera Agents app](https://github.com/apps/vera-agents)
   installed on the repo and `id-token: write` in the workflow's permissions,
   Vera posts as Vera Agents. Each run trades GitHub's signed proof of which
   repo it's in for a one-hour pass from Vera's token service
   ([`apps/token`](../apps/token/src/token.ts)), good for that repo only, to
   post comments, threads, and the check. Reading the pull request goes
   through the workflow's own token, so the app can't read code. Without the
   app, without `id-token: write`, or on pull requests from forks, Vera posts
   as github-actions; `vera-agents: false` turns it off.
6. Optionally, have Vera post under your team's own name and logo instead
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
   for Slack sign-off ([apps/slack](../apps/slack/README.md)) can be the same one.

Pull requests from forks don't get secrets, so Vera skips them with a note.

## Signing off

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

## Understanding checks (with `verify: false`)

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

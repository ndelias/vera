# Set up Vera in 5 minutes

Vera reviews each pull request on your repo and shrinks what your reviewers
have to read. It posts one comment with:

- **What this change does,** in plain words.
- **Verify:** the 3–5 spots that most need a person, each as a thread on
  its lines.
- **A walkthrough** of every change in steps, each marked Verify (look
  closely), Skim, or Cleared (safe to skip, with the reason).

It never approves, blocks, or runs your code. You need a GitHub repo you can
change settings on, and an Anthropic API key. No Slack, no server.

## 1. Add your Anthropic key (1 minute)

1. Get a key at [console.anthropic.com](https://console.anthropic.com) →
   API keys. While you're there, set a monthly spend limit (Settings →
   Limits) so a busy week can't surprise you.
2. In your repo: **Settings → Secrets and variables → Actions → New
   repository secret**. Name it `ANTHROPIC_API_KEY` and paste the key.

## 2. Add the workflow (2 minutes)

Create `.github/workflows/vera.yml` with exactly this, and commit it to
your main branch:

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
permissions:
  contents: read
  pull-requests: write
  checks: write
concurrency:
  group: vera-${{ github.event_name == 'pull_request' && 'review' || 'sign-off' }}-${{ github.event.pull_request.number || github.event.issue.number }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}
jobs:
  review:
    if: >-
      (github.event_name == 'pull_request' && !github.event.pull_request.draft) ||
      github.event_name == 'pull_request_review' ||
      (github.event_name == 'issue_comment' && github.event.issue.pull_request && contains(github.event.comment.body, '/vera sign')) ||
      github.event_name == 'pull_request_review_comment'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: ndelias/vera@v0.9.0
        with:
          anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
```

## 3. Say who reviews (1 minute, optional)

If your repo has a `CODEOWNERS` file, Vera already knows, so skip this step.

Without one, Vera still posts the spots and the walkthrough, but nobody
is asked to sign off. To fix that, add `.vera.yml` at the root of
your repo, with your reviewers' GitHub handles:

```yaml
lead: "@ana"   # asked when Vera can't tell who should review
areas:
  - name: App
    paths: ["*"]
people:
  - { handle: "@ana", role: engineer, areas: [App] }
  - { handle: "@raj", role: engineer, areas: [App] }
```

Any one of the people listed signing off is enough. A GitHub team works
too (`"@your-org/engineers"`): then anyone with write access, other than
the author, can sign off. For areas, designers, and more, see
[`examples/vera.yml`](examples/vera.yml).

## 4. Open a pull request (1 minute)

Open any pull request that isn't a draft. In a minute or two, Vera's
comment appears, with a **Vera: sign-off** check.

## Using it

- **On each Verify spot,** reply in its thread:
  - **✓** when you've checked it.
  - **A question**, and Vera answers (or asks the author when only they
    can tell).
  - **A suggested change**, with GitHub's suggestion button, so the author
    can apply it.
- **✓ on all of your spots signs you off.** Approving the pull request, or
  commenting `/vera sign-off`, still works too.
- **The check** turns green when everyone asked has signed off. Until then
  it's grey, not red: it never blocks merging.

## Good to know

- **Cost:** about 15 cents a review on your key, more on big pull requests
  (up to about 50 cents). Answering spots and signing off cost little or
  nothing.
- **What's sent where:** the pull request's title, file list, and diff go to
  Anthropic's API under your key. Vera has no server of its own, and nothing
  goes anywhere else.
- **Skipped:** draft pull requests (until they're ready for review), and
  pull requests from forks, which don't get your secrets.
- **To turn it off:** delete `.github/workflows/vera.yml`.

## If nothing shows up

- **No comment after a few minutes:** open the **Actions** tab and click the
  latest "Vera review" run; the error is in its log.
- **"invalid x-api-key":** the secret isn't the key, or has a space or line
  break in it. Paste it again.
- **"Resource not accessible by integration":** the workflow's
  `permissions:` block is missing or changed. Copy it again from step 2.

## Tell me how it goes

This is a pre-release, and I'm trying it with a few teams before announcing
it. Anything helps: what was confusing, what Vera got wrong, a spot that
caught something real. Email me at njdelias@gmail.com.

Nahuel

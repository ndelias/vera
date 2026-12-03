# Set up Vera in 5 minutes

Vera reviews each pull request on your repo and brings your reviewers the
parts that matter, so review goes faster. It posts one comment with:

- **What this change does,** in plain words.
- **Verify:** the 3–5 spots that most need a person, each as a thread on
  its lines.
- **A walkthrough** of every change in steps, each marked Verify (look
  closely), Skim, or Cleared (safe to skip, with the reason).

It never approves, blocks, or runs your code. You need a GitHub repo you can
change settings on, and an Anthropic API key. Slack is optional, and
the basic setup needs no server.

## The fast way: one command

Inside your repo, with [gh](https://cli.github.com) logged in:

```bash
npx vera-agents setup --team
```

It shows what it will do and asks first. Then it saves your Anthropic key as the repo's secret (pasted into a hidden prompt, or the one in your shell if you say so), opens a pull request with the workflow below, and links to the one-click Vera Agents install. Merge the pull request and you're done. The steps below do the same by hand.

## 1. Add your Anthropic key (1 minute)

1. Get a key at [console.anthropic.com](https://console.anthropic.com):
   **API keys → Create key**, name it `vera`, and copy it (it's shown only
   once). While you're there, set a monthly spend limit (**Settings →
   Limits**) so a busy week can't surprise you.
2. In your repo on GitHub: **Settings** (the tab at the top) → **Secrets
   and variables → Actions → New repository secret**. Name it
   `ANTHROPIC_API_KEY`, paste the key with no space or line break around
   it, and click **Add secret**.

## 2. Add the workflow (2 minutes)

1. On your repo's main page, click **Add file → Create new file**.
2. In the name box, type `.github/workflows/vera.yml` (each `/` makes a
   folder as you type).
3. Copy this (the copy icon is at its top right) and paste it into the
   editor:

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
      - uses: ndelias/vera@v0.15.1
        with:
          anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
```

4. Click **Commit changes…**, keep **Commit directly to the main branch**,
   and click **Commit changes**.

## 3. Post as Vera (1 minute, optional)

Out of the box, Vera's comments come from **github-actions**. To have them
come from **Vera Agents**, with Vera's name and logo, install the app:
open [github.com/apps/vera-agents](https://github.com/apps/vera-agents),
click **Install**, and pick this repo (or all of them).

That's all: the `id-token: write` line in the workflow lets GitHub vouch for
your repo, and Vera picks the app up on its next run. The review still runs
in your workflow on your key; the app only posts it. It can post comments,
threads, and the sign-off check on the repos you install it on, and it
can't read or change your code. Without it, or on pull requests from forks,
Vera posts as github-actions, as before.

## 4. Say who reviews (1 minute, optional)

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

No designer listed? When Vera is sure a change makes a design call (new
wording or a new step for users), it asks the `lead` to sign off on design
too. When it's only possibly one, it shows the design call to everyone
instead, without a sign-off.

## 5. Open a pull request (1 minute)

Open any pull request: **Pull requests → New pull request**, pick a
branch, then **Create pull request** twice. Use the green button itself,
not the arrow beside it, which makes a draft, and Vera skips drafts until
they're ready for review. In a minute or so, Vera's comment appears, with
a **Vera: sign-off** check.

## Using it

- **On each Verify spot,** reply in its thread:
  - **ok** (or ✓) when you've checked it. `lgtm`, `done` and 👍 work too.
  - **A question**, and Vera answers (or asks the author when only they
    can tell).
  - **A suggested change**, with GitHub's suggestion button, so the author
    can apply it.
  - **skip:** and why, if it doesn't need you (`skip: just a rename`). Vera
    looks again: if it agrees, the spot is cleared; if not, it says what
    still looks risky, and a second skip clears it anyway. Only the reviewer
    a spot is for can skip it, not the author (unless they're the only
    one asked).
- **Want a closer look somewhere Vera didn't flag?** Comment **verify:** and
  why on that line (`verify: this changes who can refund`). It becomes a
  spot for whoever owns that file (on the whole file works too). Anyone
  asked to review, or the author, can add one. Click **Comment** (or **Add single comment**,
  depending on GitHub's layout), or submit your review: comments in an unsubmitted review are only visible
  to you, so Vera can't see them yet.
- **ok on all of your spots signs you off.** Approving the pull request, or
  commenting `/vera sign-off`, still works too.
- **The check** turns green when everyone asked has signed off. Until then
  it's grey, not red: it never blocks merging.

## Design threads and screenshots

When a pull request makes a design call, Vera opens a **design thread** on
the code for each design change, up to three, on the lines that make it.
The designer it asks replies **ok** in each one; once every design thread
has an ok, design is signed off. Approving, or `/vera sign-off design`,
still covers them all at once. If a later push changes a thread's lines,
Vera asks again in that thread, and only a new ok counts there. Threads it
didn't touch keep theirs.

When your host builds a preview (Vercel and Netlify do, and tell GitHub),
Vera photographs each change on its page, before (your live site) and after
(the preview), outlined in red. Each thread gets its own change's pictures,
and Vera's comment shows them all. The workflow in step 2 already turns this on:
that's what `deployment_status`, `contents: write` and `deployments: read`
are for. The images are saved on a `vera-screens` branch of your repo
(Vera keeps the newest 50 pull requests there), so on a private repo only
your team can see them.

- **Desktop, phone, or both?** Vera takes desktop screenshots, 1280 px
  wide. If people use your app on phones too, add one line to `.vera.yml`:

  ```yaml
  screens: both   # or phone, or desktop (the default)
  ```

  On desktop only, Vera still adds phone screenshots when a change is
  clearly for phones, and anyone can ask for them on a pull request by
  commenting `/vera phone`.
- **Which pages:** Vera works out each change's page from the code. To
  name the pages yourself, add `pages: [/, /pricing]` to `.vera.yml`, and
  Vera picks from those.
- **On Vercel, add its bypass key.** Vercel locks previews to your team by
  default, so Vera can't see them until you give it the key. In Vercel, open
  your project, then **Settings → Deployment Protection → Protection Bypass
  for Automation**, and create one. Add it in GitHub as a secret named `VERCEL_AUTOMATION_BYPASS_SECRET`
  (as in step 1), then add this line under `with:` in the workflow:
  `vercel-bypass: ${{ secrets.VERCEL_AUTOMATION_BYPASS_SECRET }}`.
- **Pages behind your app's own login** are skipped, and the comment says
  which. If your tests already photograph them, see the next part.

**Screenshots your tests already take.** If your visual tests keep
screenshots in the repo (Playwright's `toHaveScreenshot`, jest-image-snapshot,
or your own) and a pull request updates them, Vera shows each changed one
before (the branch it merges into) and after (the pull request) in a **From
your tests** section of its comment, grouped by page: one pair per page,
desktop and light first, the other versions folded. Design threads point to
it. It needs no preview and no key, logins and dark mode come for free, and
nothing runs: Vera links the images straight from your repo. It looks in
`*-snapshots/`, `__image_snapshots__/`, `__screenshots__/`, `screenshots/` and
`screens/`; for another folder, add `screenshots-from: [tests/visual/]` to
`.vera.yml`.

## Optional: get it in Slack (about 10 minutes)

Each person Vera asks gets their part of the review as a Slack message:
their spots, each linked to its thread, and how many steps the walkthrough
has to verify, skim, or skip. It's updated as people push and sign off. You need to be able to add apps to
your Slack workspace, and step 3's `.vera.yml`, since Slack IDs go there.

1. **Make the app.** Go to [api.slack.com/apps](https://api.slack.com/apps)
   → **Create New App** → **From a manifest** → pick your workspace → paste
   this → **Create** → **Install to Workspace** → **Allow**:

   ```yaml
   display_information:
     name: Vera
     description: Your part of each code review, sent to you.
     background_color: "#0b0b0b"
   features:
     app_home:
       home_tab_enabled: false
       messages_tab_enabled: true
       messages_tab_read_only_enabled: true
     bot_user:
       display_name: Vera
       always_online: true
   oauth_config:
     scopes:
       bot:
         - chat:write
   settings:
     org_deploy_enabled: false
     socket_mode_enabled: false
     token_rotation_enabled: false
   ```

2. **Copy its token.** In the app's settings: **OAuth & Permissions** → copy
   the **Bot User OAuth Token** (it starts with `xoxb-`). In your repo, add
   it as a secret named `SLACK_BOT_TOKEN`, the same way as step 1.
3. **Give it to Vera.** In `.github/workflows/vera.yml`, add one line under
   `anthropic-api-key`, lined up with it:

   ```yaml
             slack-bot-token: ${{ secrets.SLACK_BOT_TOKEN }}
   ```

4. **Say who's who.** For each person in `.vera.yml`: in Slack, open their
   profile → **⋮** → **Copy member ID**, and add it to their line:

   ```yaml
     - { handle: "@ana", role: engineer, areas: [App], slack: U0123ABCD }
   ```

   Merge this before opening the pull request you want messaged: Vera reads
   `.vera.yml` from the branch a pull request merges into.

People without a `slack` ID still get everything on the pull request.

**Answering from Slack** (✓, ask, suggest a change, or not needed, with buttons, and
asking Vera questions in chat) needs Vera's small server and a GitHub App
for it to post as: about 30 minutes more, in
[`apps/slack/README.md`](apps/slack/README.md#replies-the-server).

## Good to know

- **Cost:** a few cents to about 50 cents a review on your key, depending
  on the pull request's size. Answering spots and signing off cost little or
  nothing. A design call adds about half a cent a review, for finding its
  changes and their pages.
- **What's sent where:** the pull request's title, file list, and diff go to
  Anthropic's API under your key, and nowhere else. Screenshots are taken on
  GitHub's machine running the workflow, and saved in your repo. With Vera
  Agents installed, each run also asks Vera's token service for a one-hour
  pass to post on your repo: it sends GitHub's signed proof of which repo
  the run is in, and nothing about your code. The service keeps nothing and
  logs only which repo asked and when.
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

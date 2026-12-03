# Vera in Slack

Each person Vera asks gets their part of the review as a Slack message:
their roles, where to look, and their questions. The message is updated
as people push and sign off. Three parts, each optional on top of the one
before (BUILD-PLAN, M6):

1. **Sending:** the GitHub Action messages each person. No server.
2. **Replies:** people write to Vera and it answers about the change,
   from the pull request, its diff and Vera's review. Needs the server
   in this folder.
3. **Signing off:** a Sign off button in each message opens a form with
   the person's roles and Vera's questions. Needs the server and a GitHub
   App for it to post as.

## Set it up

1. **A workspace you control.** A free Slack workspace is enough.
2. **The app.** At [api.slack.com/apps](https://api.slack.com/apps):
   Create New App → From a manifest → pick the workspace → paste
   [`manifest.yml`](manifest.yml) → Create → Install to Workspace.
3. **The token.** Under OAuth & Permissions, copy the Bot User OAuth Token
   (`xoxb-…`) and save it as a repository secret named `SLACK_BOT_TOKEN`
   (Settings → Secrets and variables → Actions). Paste it only there.
4. **The workflow.** Pass it to Vera:

   ```yaml
   - uses: ndelias/vera@v0.15.2
     with:
       anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
       slack-bot-token: ${{ secrets.SLACK_BOT_TOKEN }}
   ```

5. **Who's who.** In Slack, open each person's profile → ⋮ → Copy member
   ID, and add it to their entries in `.vera.yml`:

   ```yaml
   people:
     - { handle: "@ana", role: engineer, areas: [Checkout], slack: U0123ABCD }
   ```

   Vera reads `.vera.yml` from the branch a pull request merges into, so
   new IDs start working on the pull requests opened after they're merged,
   not on the one that adds them.

People without a `slack` ID are skipped; the comment on the pull request
still has everyone's part. Which message went to whom is kept hidden in
that comment, so there's nothing else to store. The Action signs that
record; this server can't check the signature, so each sign-off and spot
answer it posts says which conversation it came from, and the Action counts
it only when its signed record has that person's message there. If you
update the Action, redeploy the server too, or sign-offs and ✓ from Slack
won't count.

## Replies: the server

With the server, anyone Vera has messaged can write back. A reply in a
review's thread is about that pull request; a new message is about the
latest one Vera sent them. Vera reads the pull request, its diff and its
own review comment, answers in the thread, and keeps answering follow-ups
there. It explains; it never approves, and it only talks about pull
requests it has asked that person to review.

Each answer is one call to Claude on your Anthropic key. The change is
cached, so follow-ups in the same thread within a few minutes cost less.

It's a few plain request handlers (`src/`) and one file for the host
(`api/events.ts`). On Vercel:

1. **Deploy.** Vercel → Add New → Project → import your copy of the Vera
   repo → Root Directory `apps/slack`, Framework Preset "Other" → Deploy.
   Note the address, like `https://vera-slack.vercel.app`.
2. **Its settings.** In the Vercel project: Settings → Environment
   Variables, then redeploy:

   | Name | What |
   | --- | --- |
   | `SLACK_BOT_TOKEN` | The same `xoxb-…` token as the Action's |
   | `SLACK_SIGNING_SECRET` | Slack app → Basic Information → Signing Secret. Proves requests come from Slack |
   | `ANTHROPIC_API_KEY` | The key answers are charged to |
   | `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY` | The GitHub App's, for signing off (below). With them, the server reads pull requests as the app too, so it needs no `GITHUB_TOKEN` |
   | `GITHUB_TOKEN` | Without the app: a fine-grained token, read-only: Contents and Pull requests on the repos Vera reviews. Optional for public repos, but without it GitHub allows 60 reads an hour |
   | `VERA_MODEL` | Optional. Defaults to `claude-sonnet-5-5` |

3. **Point Slack at it.** Slack app → App Manifest → paste
   [`manifest.yml`](manifest.yml) with your address in both `request_url`s
   (`https://…/api/events`) → Save. Slack checks the address right away.
   Then reinstall the app when Slack asks, for the new permission to read
   the messages people send Vera.

On another host, copy `api/events.ts` and swap in that host's way of
running work after the response.

## Signing off in Slack

With this part, each message has a **Sign off** button while any of the
person's roles is waiting. It opens a form: the roles to sign off for, and
Vera's questions when they're the engineer. Sending it posts their sign-off
on the pull request, a `/vera sign-off` comment with their numbered
answers, as the team's GitHub App. From there it's the same as signing off
on GitHub: Vera grades the answers, updates the check and the comment, and
updates the Slack message. Their answers are visible on the pull request,
as they would be in an approval.

By default (since v0.9) the message also lists the person's spots to
verify, each with three buttons. (Vera's questions in the Sign off form
come only with the Action's `verify: false`.) **Verified**
posts ✓ in the spot's thread on the pull request. **Explain this** opens a
box for a question; Vera answers in Slack and copies the question and its
answer into the thread, asking the author there when only they can tell.
**Needs a change** opens a box for what should change and, if they have
it, the code, which goes in the thread as a suggestion the author can
apply. **Not needed** opens a box for why the spot doesn't need them; it
goes in the thread as their `skip:`, and Vera looks again there, as for a
skip typed on GitHub. ✓ on all of their spots signs them off as engineer.
Nothing extra to set up: it uses the same app and the same Slack settings.

Why an app: Vera only counts what GitHub vouches for. GitHub records who
wrote each comment, and Vera counts a Slack sign-off only when the app
wrote it, so nobody can paste one in. The server signs off only for the
person whose direct message the button is in, and only for roles they're
asked for.

1. **Create the app.** GitHub → Settings → Developer settings → GitHub
   Apps → New GitHub App. Give it a name nobody on GitHub has used, like
   `vera-yourteam`; the comments will show as `vera-yourteam[bot]`.
   Homepage: your repo's address. Webhook: untick Active. Repository
   permissions: Contents **Read-only**, Pull requests **Read and write**.
   Only on this account. Create.
2. **Its key.** On the app's page, note the App ID, then Generate a
   private key (a `.pem` file downloads).
3. **Install it** (Install App, on the left) on the repos Vera reviews.
4. **The server's settings.** In the Vercel project, add `GITHUB_APP_ID`
   and `GITHUB_APP_PRIVATE_KEY` (the whole `.pem` file's text, from
   `-----BEGIN` to the end), remove `GITHUB_TOKEN`, and redeploy. Then
   delete the `.pem` file. On a Mac, `pbcopy < your-key.pem` copies it
   without opening it (Finder hides the `.pem` ending, so check the name
   with `ls`).
5. **The button.** If your Slack app was set up before v0.8.0: Slack app →
   Interactivity & Shortcuts → on, Request URL the same
   `https://…/api/events` address → Save Changes. A new app from
   [`manifest.yml`](manifest.yml) has this already.
6. **The workflow.** Tell the Action the app's name, as it appears in its
   address (`github.com/apps/<name>`):

   ```yaml
   - uses: ndelias/vera@v0.15.2
     with:
       anthropic-api-key: ${{ secrets.ANTHROPIC_API_KEY }}
       slack-bot-token: ${{ secrets.SLACK_BOT_TOKEN }}
       slack-app: vera-yourteam
   ```

   The input adds the button and tells Vera which app's sign-offs count.
   Without it, Slack sign-offs are ordinary comments and don't count.

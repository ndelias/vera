import Link from "next/link";
import { AgentsShowcase } from "@/components/AgentsShowcase";
import { Arrow } from "@/components/Arrow";
import { HeroTitle } from "@/components/HeroTitle";
import { InstallCommand } from "@/components/InstallCommand";
import { LaunchClip } from "@/components/LaunchClip";
import { Mark } from "@/components/Mark";
import { NodeFlow } from "@/components/NodeFlow";
import showcase from "@/lib/showcase.json";
import { AGENTS, APP_URL, INSTALL, MARKETPLACE_URL, RELEASES_URL, SAFE, SETUP_URL, WHATS_NEW } from "@/lib/product-content";

// The product page (Nahuel's calls, 2 Dec 2026): it sells Vera as a tool to install. The install
// command leads; the research behind it is on /research, linked from the footer.
export default function Product() {
  return (
    <>
      <section className="hero reveal" aria-labelledby="hero-title">
        <p className="eyebrow">Vera · review for the AI era</p>
        <HeroTitle />
        <p className="lede hero-lede">
          AI doubled the code in every change, and review didn&apos;t get faster. Vera reads each pull request and brings
          reviewers the parts that matter: the few spots that need a person, a walkthrough of the rest, and sign-off
          right where the work is.
        </p>
        <InstallCommand command={INSTALL} />
        <p className="muted hero-note">
          Adds Vera to Claude Code. Or review any pull request straight from the terminal. Free and open source, on your
          own key.
        </p>
        <div className="hero-actions">
          <a href={SETUP_URL} className="pill">Set up for your team<Arrow /></a>
          <Link href="/demo" className="pill is-quiet">Watch the demo</Link>
        </div>
      </section>

      <section className="section" aria-label="Vera on a real pull request">
        <LaunchClip />
      </section>

      <section className="section" aria-label="How Vera works on one change">
        <p className="flow-lede">One pull request in. The right people brought in, each with only their part.</p>
        <NodeFlow />
      </section>

      <section className="section" id="how">
        <div className="section-head">
          <h2>Four steps, one change</h2>
          <p>
            Agents read each pull request and plain code decides who signs off. Nothing runs the code or pushes to it.
          </p>
        </div>
        <AgentsShowcase agents={AGENTS} />
      </section>

      <section className="section" id="preview">
        <div className="section-head">
          <h2>What a reviewer sees</h2>
          <p>One comment on the pull request, a thread on each spot, and one check. None of them blocks the merge.</p>
        </div>
        <figure className="pr-mock">
          <div className="pr-mock-head">
            <span className="pr-mock-avatar" aria-hidden="true"><Mark size={18} /></span>
            <strong>vera</strong>
            <span className="muted">commented on #482 · Move checkout totals to the new pricing service</span>
          </div>
          <div className="pr-mock-body">
            <div>
              <p className="pr-mock-headline"><strong>Verify 3 spots</strong> <span className="muted">(40 of 212 changed lines)</span></p>
              <p className="pr-mock-about">
                <strong>What this change does:</strong> Moves checkout totals to the new pricing service and adds a rounding
                line to the order summary.
              </p>
            </div>
            <div>
              <h3 className="pr-mock-label">Spots, each a thread on its lines</h3>
              <ul className="pr-mock-list">
                <li><span className="risk is-high" />totals.ts L40–88 · Calls the pricing service <span className="muted">· a timeout leaves the total undefined</span> · <strong>ok from @ana</strong></li>
                <li><span className="risk is-mid" />OrderSummary.tsx L12–30 · New rounding line <span className="muted">· discount codes may round differently</span> · <strong>@ana asked a question</strong></li>
                <li><span className="risk" />totals.test.ts L1–60 · Tests for the new totals <span className="muted">· none covers a timeout · waiting</span></li>
              </ul>
            </div>
            <div>
              <h3 className="pr-mock-label">Walkthrough · 4 steps · 2 to verify · 1 to skim · 1 cleared</h3>
              <ol className="pr-mock-questions">
                <li>Calls the pricing service for totals <span className="muted">· Verify</span></li>
                <li>Adds the rounding line to the order summary <span className="muted">· Verify</span></li>
                <li>Tests the new totals <span className="muted">· Skim</span></li>
                <li>Updates the lockfile <span className="muted">· Cleared, lockfile</span></li>
              </ol>
            </div>
            <div>
              <h3 className="pr-mock-label">Sign-off · waiting on 2 of 2</h3>
              <ul className="pr-mock-list">
                <li><span className="signoff" />Engineer · @ana <span className="muted">· 1 of 3 spots ok</span></li>
                <li><span className="signoff" />Design (as lead) · @lena <span className="muted">· waiting · the order summary changes</span></li>
              </ul>
            </div>
          </div>
          <figcaption className="muted">
            An example in the layout Vera posts.{" "}
            <a href="https://github.com/ndelias/vera/pull/61#issuecomment-7267466635">See a real one on GitHub</a>.
          </figcaption>
        </figure>
      </section>

      <section className="section" id="design">
        <div className="grid-2 split">
          <div className="section-head" style={{ marginBottom: 0 }}>
            <h2>Designers see the change, not the code</h2>
            <p>
              When a pull request makes a design call, each design change gets its own thread, on the lines that make
              it, for the designer. Their ok there is their sign-off.
            </p>
            <ul className="ticks">
              <li><strong>From your preview.</strong> Vera photographs each change on your live site and on the preview, zoomed in and outlined in red.</li>
              <li><strong>From your tests.</strong> If your visual tests keep screenshots in the repo, the ones a pull request updates show up before and after, with no preview needed.</li>
              <li><strong>Only what changed is asked again.</strong> A later push to a change&apos;s lines asks the designer again in that thread; the others keep their ok.</li>
            </ul>
          </div>
          <figure className="pr-mock design-mock" aria-label="An example design thread">
            <div className="pr-mock-head">
              <span className="pr-mock-avatar" aria-hidden="true"><Mark size={18} /></span>
              <strong>vera-agents</strong>
              <span className="muted">on Header.tsx L60</span>
            </div>
            <div className="pr-mock-body">
              <p><strong>Design 1 of 2</strong> <span className="muted">· / · for @lena</span></p>
              <p>New wording on the r&eacute;sum&eacute; link in the header.</p>
              <div className="frames">
                <div className="frame">
                  <span className="frame-label">Before</span>
                  <div className="frame-page" aria-hidden="true">
                    <span className="frame-bar" /><span className="frame-link">Resume</span>
                  </div>
                </div>
                <div className="frame">
                  <span className="frame-label">After</span>
                  <div className="frame-page" aria-hidden="true">
                    <span className="frame-bar" /><span className="frame-link is-outlined">R&eacute;sum&eacute;</span>
                  </div>
                </div>
              </div>
              <p className="pr-mock-reply"><strong>@lena</strong> ok</p>
            </div>
            <figcaption className="muted">An example in the layout Vera posts, drawn for this page.</figcaption>
          </figure>
        </div>
      </section>

      <section className="section" id="posts-as-vera">
        <div className="grid-2 split">
          <div className="section-head" style={{ marginBottom: 0 }}>
            <h2>Comments from Vera, not a bot account</h2>
            <p>
              Install the <a href={APP_URL}>Vera Agents</a> app on your repo and every comment, thread, and check comes from
              Vera, with its name and logo. The review still runs in your own workflow, on your own key: the app only
              posts it, and can&apos;t read your code.
            </p>
          </div>
          <div className="card app-card">
            <div className="app-card-head">
              <span className="pr-mock-avatar" aria-hidden="true"><Mark size={22} /></span>
              <div>
                <strong>vera-agents</strong> <span className="bot-label">bot</span>
                <p className="muted">Posts comments, threads, and the sign-off check. No access to code.</p>
              </div>
            </div>
            <a href={APP_URL} className="pill is-quiet">Install Vera Agents<Arrow /></a>
          </div>
        </div>
      </section>

      <section className="section" id="rules">
        <div className="grid-2 rules">
          <div className="section-head" style={{ marginBottom: 0 }}>
            <h2>Agents propose, code decides</h2>
            <p>
              Who has to sign off comes from the repo&apos;s <code>.vera.yml</code>, or its CODEOWNERS, not from a model. The
              agents suggest areas and where to look; code decides who is asked and records who signed off. An agent
              can&apos;t talk its way past the rules.
            </p>
          </div>
          <pre className="code-card" aria-label="Example .vera.yml">
{`# .vera.yml
lead: "@lena"   # when Vera isn't sure

areas:
  - name: Checkout
    description: Cart and payment
    paths: ["src/checkout/"]
  - name: Search
    paths: ["src/search/"]
    lead: "@sam"

people:
  - handle: "@ana"
    role: engineer
    areas: [Checkout]
  - handle: "@dev"
    role: design
    areas: [Checkout, Search]`}
          </pre>
        </div>
      </section>

      <section className="section" id="safe">
        <div className="section-head">
          <h2>Safe to try on a real repo</h2>
          <p>Free and open source under Apache 2.0. Four promises hold whichever way you run it.</p>
        </div>
        <div className="grid-4">
          {SAFE.map((x) => (
            <div key={x.title} className="card list" style={{ gap: 8 }}>
              <h3>{x.title}</h3>
              <p className="muted">{x.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="section" id="showcase">
        <div className="section-head">
          <h2>On real pull requests</h2>
          <p>Well-known open-source projects, each run once through Vera. About seven seconds and a few cents each.</p>
        </div>
        <ul className="teaser">
          {showcase.runs.map((r) => (
            <li key={r.pull.url}>
              <a href={r.pull.url} className="teaser-repo">{r.pull.repo.split("/")[1]}</a>
              <span className="teaser-title">{r.pull.title.split("`").map((part, i) => (i % 2 ? <code key={i}>{part}</code> : part))}</span>
              <span className="muted">Flagged first: {r.spots[0]?.what ?? "nothing to verify"}</span>
            </li>
          ))}
        </ul>
        <p className="chart-note">
          <Link href="/showcase">See each one in full, exactly as Vera wrote it<Arrow /></Link>
        </p>
      </section>

      <section className="section" id="install">
        <div className="section-head">
          <h2>Install</h2>
          <p>Two ways in. Both run on your own Anthropic key.</p>
        </div>
        <div className="grid-2">
          <div className="card list path-card">
            <p className="eyebrow">Just you</p>
            <h3>One command</h3>
            <InstallCommand command={INSTALL} />
            <p className="muted">
              Adds Vera to Claude Code, after showing what it adds and where, and saves your Anthropic key for it. Then ask it to{" "}
              <em>review the pull request for my branch</em>. Or review straight from the terminal:
            </p>
            <InstallCommand command="npx vera-agents review <pull request link>" />
            <p className="muted">Nothing is posted anywhere: the review is yours to read.</p>
          </div>
          <div className="card list path-card">
            <p className="eyebrow">Your team</p>
            <h3>The GitHub Action, in one command</h3>
            <InstallCommand command="npx vera-agents setup --team" />
            <p className="muted">
              Run it inside the repo. It saves your key as the repo&apos;s secret, opens a pull request with the workflow,
              and links to the Vera Agents app. Or by hand, in 5 minutes:
            </p>
            <ol className="install-steps">
              <li>Add your Anthropic key as a repository secret, <code>ANTHROPIC_API_KEY</code>.</li>
              <li>Add the workflow from the setup guide.</li>
              <li>Install <a href={APP_URL}>Vera Agents</a>, so comments come from Vera.</li>
              <li>Open a pull request. Vera&apos;s comment appears in about a minute.</li>
            </ol>
            <div className="path-actions">
              <a href={SETUP_URL} className="pill">The setup guide<Arrow /></a>
              <a href={MARKETPLACE_URL} className="pill is-quiet">On the Marketplace</a>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="new">
        <div className="section-head">
          <h2>What&apos;s new</h2>
          <p><a href={RELEASES_URL}>All releases</a></p>
        </div>
        <ol className="whats-new">
          {WHATS_NEW.map((r) => (
            <li key={r.version}>
              <span className="whats-new-version">{r.version}</span>
              <div>
                <h3>{r.title}</h3>
                <p className="muted">{r.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}

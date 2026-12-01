import type { Metadata } from "next";
import { Arrow } from "@/components/Arrow";
import showcase from "@/lib/showcase.json";

export const metadata: Metadata = {
  title: "Showcase",
  description: "Vera on real pull requests from well-known open-source projects, exactly as it wrote them.",
};

type Run = (typeof showcase.runs)[number];
const RISK: Record<string, string> = { high: "is-high", medium: "is-mid", low: "" };
const LEVEL: Record<string, string> = { verify: "Verify", skim: "Skim", cleared: "Cleared" };

/** Vera's text with its `code` spans as code, as GitHub shows them. */
function Text({ children }: { children: string }) {
  return <>{children.split(/(`[^`]+`)/).map((part, i) => (i % 2 ? <code key={i}>{part.slice(1, -1)}</code> : part))}</>;
}

// Each run is `vera review <URL> --json` once, on a public pull request, with Vera's
// words as it wrote them (lib/showcase.json). Copy is a draft in Nahuel's voice.
export default function Showcase() {
  return (
    <>
      <div className="page-head">
        <p className="eyebrow">Showcase</p>
        <h1>Vera on real pull requests</h1>
        <p className="lede">
          Pull requests from well-known open-source projects, each run once through Vera and shown exactly as it wrote
          them. What the change does, the spots a reviewer should check, and a walkthrough of the rest, in about seven
          seconds and a few cents each.
        </p>
        <p className="muted">
          Try it on any pull request with your own key: <code>npx vera-agents review &lt;pull request URL&gt;</code>
        </p>
      </div>
      {showcase.runs.map((r) => (
        <ShowcaseRun key={r.pull.url} r={r} />
      ))}
      <section className="section">
        <p className="muted">
          Vera&apos;s output, unedited, from {showcase.ranAt}. It hasn&apos;t been checked by these projects&apos;
          maintainers, and a run on the same pull request can pick slightly different spots. Vera never approves or
          blocks: these are where a person should look, not verdicts.
        </p>
      </section>
    </>
  );
}

function ShowcaseRun({ r }: { r: Run }) {
  return (
    <section className="section" aria-labelledby={`run-${r.pull.number}`}>
      <figure className="pr-mock showcase-run">
        <div className="pr-mock-head">
          <strong>{r.pull.repo}</strong>
          <a href={r.pull.url} id={`run-${r.pull.number}`}>
            #{r.pull.number} · <Text>{r.pull.title}</Text>
            <Arrow />
          </a>
          <span className="muted">
            {r.pull.files} files · +{r.pull.additions} −{r.pull.deletions}
          </span>
        </div>
        <div className="pr-mock-body">
          {r.about ? (
            <p className="pr-mock-about">
              <strong>What this change does:</strong> <Text>{r.about}</Text>
            </p>
          ) : null}
          <div>
            <h3 className="pr-mock-label">{r.headline}</h3>
            <ol className="pr-mock-list showcase-spots">
              {r.spots.map((s) => (
                <li key={`${s.file}:${s.lines}`}>
                  <span className={`risk ${RISK[s.risk] ?? ""}`} aria-hidden="true" />
                  <a href={s.url} title={s.file}>
                    {s.label} L{s.lines.replace(/^L/, "")}
                  </a>{" "}
                  · <Text>{s.what}</Text>. <span className="muted"><Text>{s.why}</Text></span>
                  <span className="sr-only"> ({s.risk} risk)</span>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <h3 className="pr-mock-label">Walkthrough · {r.walk.length} steps</h3>
            <ol className="showcase-walk">
              {r.walk.map((s) => (
                <li key={s.title}>
                  <p>
                    <strong><Text>{s.title}</Text></strong> <span className={`level is-${s.level}`}>{LEVEL[s.level]}</span>
                  </p>
                  <p className="muted">
                    <Text>{s.explain}</Text>
                    {s.level === "cleared" && s.why.length ? ` Cleared: ${s.why.join(", ").toLowerCase()}.` : ""}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </div>
        <figcaption className="muted">
          ${r.cost.toFixed(2)} · {r.seconds} s · {r.modelCalls} model calls on {r.model.replace(/^claude-/, "Claude ").replace(/-(\d)-(\d)$/, " $1.$2").replace("sonnet", "Sonnet")}
        </figcaption>
      </figure>
    </section>
  );
}

import { DitherMark } from "./DitherMark";

// What Vera reads for one pull request (left) and who it brings in, each with only their
// part (right), in plain words for someone new (Nahuel's call, 2 Dec 2026). Lime pulses
// travel along the lines (CSS only); with reduced motion the lines are still.

const INPUTS = [
  { label: "Your pull request", detail: "the code that changed" },
  { label: "Your rules", detail: "who owns what, from .vera.yml or CODEOWNERS" },
];
const OUTPUTS = [
  { label: "Engineering", detail: "the 4 spots to verify", lime: false },
  { label: "Design", detail: "before-and-after screenshots", lime: true },
  { label: "Docs", detail: "what changed in the docs", lime: false },
];

export function NodeFlow() {
  return (
    <figure className="flow" aria-label="Vera reads your pull request and your rules for who owns what, then brings in engineering, design and docs, each with only their part.">
      <div className="flow-side">
        <p className="flow-heading">What Vera reads</p>
        {INPUTS.map((x, i) => (
          <div key={x.label} className="flow-row">
            <span className="flow-pill is-two">
              <strong>{x.label}</strong>
              <span>{x.detail}</span>
            </span>
            <span className="flow-line" aria-hidden="true">
              <span className="flow-pulse" style={{ animationDelay: `${i * 0.6}s` }} />
            </span>
          </div>
        ))}
      </div>
      <div className="flow-core">
        <div className="flow-core-inner">
          <DitherMark label="Vera's mark in 3D, turning" />
        </div>
      </div>
      <div className="flow-side">
        <p className="flow-heading is-right">Who it brings in</p>
        {OUTPUTS.map((o, i) => (
          <div key={o.label} className="flow-row">
            <span className="flow-line" aria-hidden="true">
              <span className="flow-pulse" style={{ animationDelay: `${1.2 + i * 0.6}s` }} />
            </span>
            <span className={`flow-pill is-two${o.lime ? " is-lime" : ""}`}>
              <strong>{o.label}</strong>
              <span>{o.detail}</span>
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}

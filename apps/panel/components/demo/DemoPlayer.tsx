"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createTrace, record, totals, type AgentName, type TraceEvent } from "@vera/core/trace";
import { Arrow } from "../Arrow";
import { DotNumber } from "../DotNumber";
import { Mark } from "../Mark";
import {
  ABOUT,
  ADDED,
  BEFORE_REVIEW,
  CHANGE,
  CHANGED,
  CLEARED_LINES,
  DESIGN_CALL,
  REMOVED,
  SPOTS,
  SPOT_LINES,
  WALK,
  afterReview,
  askEvents,
  okEvent,
  suggestEvents,
  threadOf,
  type Level,
  type Risk,
  type Spot,
} from "@/lib/demo/run";

// Replays the scripted run the way a real run plays: events arrive in order,
// spaced by their own timings (long waits for people are compressed), and
// everything on screen is derived from the events so far. The run stops at
// the reviewer's turn: the visitor answers each spot (ok, a question for
// Vera, or a suggested change), and their last ok plays the rest.

type Phase = "idle" | "watch" | "review" | "signoff" | "done";
type Chat = Extract<TraceEvent, { type: "chat" }>;

const AGENTS: { id: AgentName; name: string; job: string }[] = [
  { id: "briefer", name: "Briefer", job: "Verify" },
  { id: "triage", name: "Triage", job: "Cleared" },
  { id: "guide", name: "Guide", job: "Walkthrough" },
  { id: "explainer", name: "Explainer", job: "Answers" },
];
const MAX_GAP_MS = 1500; // waits longer than this (people, mostly) play in this long
const RISK_LABEL: Record<Risk, string> = { high: "High risk", mid: "Medium risk", low: "Low risk" };
const LEVEL_LABEL: Record<Level, string> = { verify: "Verify", skim: "Skim", cleared: "Cleared" };

const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));
const usd = (n: number) => `$${n.toFixed(n < 0.1 ? 3 : 2)}`;
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const clock = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
};
const levelOf = (path: string) => WALK.find((s) => s.files.includes(path))?.level;

export function DemoPlayer() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [events, setEvents] = useState<TraceEvent[]>([]);
  const [queue, setQueue] = useState<TraceEvent[]>(BEFORE_REVIEW);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2>(1);
  const [reviewStart, setReviewStart] = useState(0);
  const logRef = useRef<HTMLOListElement>(null);
  const spotsRef = useRef<HTMLDivElement>(null);
  // Replies already sent, so a double click can't send one twice.
  const sent = useRef(new Set<string>());

  // Play the next event after its own gap (compressed), while playing.
  useEffect(() => {
    if (!playing) return;
    if (cursor >= queue.length) {
      setPlaying(false);
      if (phase === "watch") setPhase("review");
      if (phase === "signoff") setPhase("done");
      return;
    }
    const prev = cursor === 0 ? 0 : queue[cursor - 1]!.at;
    const gap = Math.min(MAX_GAP_MS, Math.max(120, queue[cursor]!.at - prev));
    const id = window.setTimeout(() => {
      setEvents((es) => [...es, queue[cursor]!]);
      setCursor((c) => c + 1);
    }, gap / speed);
    return () => window.clearTimeout(id);
  }, [cursor, phase, playing, queue, speed]);

  // Keep the newest step in view inside the run log (not the page).
  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [events.length]);

  // When it's the reviewer's turn, bring the spots into view.
  useEffect(() => {
    if (phase !== "review") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    spotsRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [phase]);

  const trace = useMemo(() => {
    const t = createTrace();
    for (const e of events) record(t, e);
    return t;
  }, [events]);
  const sums = totals(trace);

  const done = (agent: AgentName) => events.some((e) => e.type === "agent.output" && e.agent === agent);
  const status = (agent: AgentName) => {
    const started = events.findLastIndex((e) => e.type === "agent.start" && e.agent === agent);
    const ended = events.findLastIndex((e) => e.type === "agent.end" && e.agent === agent);
    return started < 0 ? "waiting" : started > ended ? "running" : "done";
  };
  const chats = events.filter((e): e is Chat => e.type === "chat");
  const thread = (spot: Spot) => chats.filter((c) => c.channel === threadOf(spot.id));
  const isOk = (spot: Spot) => thread(spot).some((c) => c.who === "@you" && c.text === "ok");
  const suggested = (spot: Spot) => thread(spot).some((c) => c.who === "@you" && c.text.startsWith(spot.suggest?.text ?? "\u0000"));
  const asked = (spot: Spot, q: string) => thread(spot).some((c) => c.who === "@you" && c.text === q);
  const okCount = SPOTS.filter(isOk).length;
  const signoffs = new Map<string, Extract<TraceEvent, { type: "signoff" }>>();
  for (const e of events) if (e.type === "signoff") signoffs.set(e.role, e);
  const passed = events.some((e) => e.type === "rule.eval" && e.rule === "Vera: sign-off" && e.matched);
  const slack = chats.filter((c) => c.via === "slack");
  const current = AGENTS.find((a) => status(a.id) === "running");
  const elapsed = events.at(-1)?.at ?? 0;

  const start = () => {
    setPhase("watch");
    setPlaying(true);
  };
  const restart = () => {
    sent.current.clear();
    setEvents([]);
    setQueue(BEFORE_REVIEW);
    setCursor(0);
    setReviewStart(0);
    setPhase("watch");
    setPlaying(true);
  };
  const next = () => (events.at(-1)?.at ?? 0) + 300;
  const play = (more: TraceEvent[]) => {
    setQueue((q) => [...q, ...more]);
    setPlaying(true);
  };
  /** Sends one reply, once: a second click before the first one plays does nothing. */
  const once = (key: string, more: () => TraceEvent[]) => {
    if (playing || sent.current.has(key)) return;
    sent.current.add(key);
    play(more());
  };
  const ask = (spot: Spot, id: string) => {
    const a = spot.asks.find((x) => x.id === id);
    if (a) once(`${spot.id}:ask:${id}`, () => askEvents(next(), spot, a));
  };
  const suggest = (spot: Spot) => {
    if (spot.suggest) once(`${spot.id}:suggest`, () => suggestEvents(next(), spot));
  };
  const ok = (spot: Spot) => once(`${spot.id}:ok`, () => [okEvent(next(), spot)]);

  // Once every spot has its ok on screen, you're signed off as engineer and the
  // rest of the run plays. From the replies themselves, so clicks in quick
  // succession can't skip it or start it twice.
  useEffect(() => {
    if (phase !== "review" || playing || okCount < SPOTS.length) return;
    const at = (events.at(-1)?.at ?? 0) + 300;
    setReviewStart(at);
    setQueue((q) => [...q, ...afterReview(at)]);
    setPhase("signoff");
    setPlaying(true);
  }, [events, okCount, phase, playing]);

  return (
    <div className="demo" data-phase={phase}>
      <div className="demo-bar">
        <span className="demo-tag">Scripted demo · fictional company</span>
        <div className="demo-controls">
          {phase === "idle" ? (
            <button type="button" className="pill" onClick={start}>
              Start the demo<Arrow />
            </button>
          ) : (
            <>
              {phase === "watch" || phase === "signoff" ? (
                <button type="button" className="pill is-quiet" onClick={() => setPlaying((p) => !p)} aria-pressed={!playing}>
                  {playing ? "Pause" : "Play"}
                </button>
              ) : null}
              <button type="button" className="pill is-quiet" onClick={restart}>
                Restart
              </button>
              <div className="segmented" role="group" aria-label="Speed">
                {([1, 2] as const).map((s) => (
                  <button key={s} type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)}>
                    {s}x
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      <p className="demo-status" aria-live="polite">
        {phase === "idle"
          ? "Larkspur is a made-up online shop. One of its engineers opened a pull request written with a coding agent. Start the demo to watch Vera work on it, then review it yourself."
          : phase === "review"
            ? `Your turn: you're the engineer asked to review. Answer each spot: ok, ask Vera, or suggest a change. ${okCount} of ${SPOTS.length} ok.`
            : phase === "done"
              ? `Signed off: everyone was done ${clock(elapsed - reviewStart)} after your review (the waits played compressed).`
              : phase === "signoff"
                ? "You're signed off. Waiting for design, in Slack. Each long wait plays in a second."
                : current
                  ? `${current.name} is working: ${current.job.toLowerCase()}.`
                  : events.at(-1)?.type === "rule.eval" || events.at(-1)?.type === "signoff"
                    ? "Reading .vera.yml: who is asked."
                    : "Starting…"}
      </p>

      <div className="demo-grid">
        <section className="demo-pr" aria-label="The pull request">
          <header className="demo-pr-head">
            <p className="demo-repo">
              {CHANGE.repo} <span className="muted">#{CHANGE.number}</span>
            </p>
            <h2>{CHANGE.title}</h2>
            <p className="muted demo-meta">
              {CHANGE.author}, with a coding agent · <span className="mono">+{ADDED} −{REMOVED}</span> · {CHANGE.files.length} files
            </p>
            <p className={`demo-check${passed ? " is-passed" : ""}`}>
              <span className="demo-check-dot" aria-hidden="true" />
              Vera: sign-off · {passed ? "all signed off" : signoffs.size ? `waiting on ${[...signoffs.values()].filter((s) => s.status !== "approved").length} of ${signoffs.size}` : "not started"}
            </p>
          </header>

          <ul className="demo-files" aria-label="Changed files">
            {CHANGE.files.map((f) => {
              const level = done("guide") ? levelOf(f.path) : undefined;
              return (
                <li key={f.path}>
                  <span className="mono demo-path">{f.path}</span>
                  <span className="mono muted demo-lines">
                    +{f.added} −{f.removed}
                  </span>
                  {level ? <span className={`level is-${level}`}>{LEVEL_LABEL[level]}</span> : <span />}
                </li>
              );
            })}
          </ul>

          <div className="demo-comment">
            <div className="pr-mock-head">
              <span className="pr-mock-avatar" aria-hidden="true">
                <Mark size={18} />
              </span>
              <strong>vera</strong>
              <span className="muted">{passed ? "reviewed this pull request" : events.length ? "is reviewing this pull request" : "will comment here"}</span>
            </div>
            <div className="demo-comment-body">
              {done("briefer") ? (
                <div className="demo-block">
                  <p className="pr-mock-headline">
                    <strong>Verify {SPOTS.length} spots</strong>{" "}
                    <span className="muted">
                      ({SPOT_LINES} of {CHANGED} changed lines){done("triage") ? ` · ${CLEARED_LINES} cleared by Vera` : ""}
                    </span>
                  </p>
                  {done("triage") ? (
                    <p className="pr-mock-about">
                      <strong>What this change does:</strong> {ABOUT}
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="muted demo-empty">Vera&apos;s comment appears here as the agents finish.</p>
              )}

              {signoffs.size ? (
                <div className="demo-block">
                  <h3 className="pr-mock-label">Sign-off</h3>
                  <ul className="pr-mock-list demo-signoffs">
                    {[...signoffs.values()].map((s) => (
                      <li key={s.role}>
                        <span className={`signoff${s.status === "approved" ? " is-done" : ""}`} aria-hidden="true" />
                        <strong>{s.role}</strong> <span className="muted">{s.who}</span>{" "}
                        <span className="muted">
                          {s.status === "approved"
                            ? `· signed off in ${s.via === "slack" ? "Slack" : "GitHub"}${s.note ? ` · ${s.note}` : ""}`
                            : s.role === "Engineer"
                              ? `· ${okCount} of ${SPOTS.length} spots ok`
                              : `· waiting · ${DESIGN_CALL}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {done("guide") ? (
                <div className="demo-block">
                  <h3 className="pr-mock-label">
                    Walkthrough · {WALK.length} steps · {WALK.filter((s) => s.level === "verify").length} to verify ·{" "}
                    {WALK.filter((s) => s.level === "skim").length} to skim · {WALK.filter((s) => s.level === "cleared").length} cleared
                  </h3>
                  <ol className="demo-walk">
                    {WALK.map((s) => (
                      <li key={s.title}>
                        <p>
                          <strong>{s.title}</strong> <span className={`level is-${s.level}`}>{LEVEL_LABEL[s.level]}</span>
                        </p>
                        <p className="muted">
                          {s.explain}
                          {s.reason ? ` Cleared: ${s.reason}.` : ""}
                        </p>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </div>
          </div>

          {done("briefer") ? (
            <div className="demo-spots" ref={spotsRef}>
              <div className="pr-mock-head">
                <strong>Spots to verify</strong>
                <span className="muted">each a thread on its lines, for @you</span>
              </div>
              {SPOTS.map((spot, i) => {
                const msgs = thread(spot);
                const okd = isOk(spot);
                return (
                  <div key={spot.id} className={`demo-spot${okd ? " is-ok" : ""}`}>
                    <p className="demo-spot-head">
                      <span className={`risk is-${spot.risk}`} aria-hidden="true" />
                      <strong>
                        Verify {i + 1} of {SPOTS.length}
                      </strong>{" "}
                      <span className="muted">
                        · {RISK_LABEL[spot.risk]} · <span className="mono">{spot.file}</span> L{spot.lines}
                      </span>
                      {okd ? <span className="level is-ok">ok</span> : null}
                    </p>
                    <p>
                      {spot.what}. <span className="muted">{spot.why}</span>
                    </p>
                    <pre className="demo-diff" aria-label={`From ${spot.file}`}>
                      {spot.diff.map((line) => (
                        <span key={line} className={line.startsWith("+") ? "is-add" : line.startsWith("-") ? "is-del" : undefined}>
                          {line}
                        </span>
                      ))}
                    </pre>
                    {msgs.length ? (
                      <ol className="demo-chat">
                        {msgs.map((c, j) => (
                          <ChatLine key={j} chat={c} />
                        ))}
                      </ol>
                    ) : null}
                    {phase === "review" && !okd ? (
                      <div className="demo-actions" role="group" aria-label={`Answer spot ${i + 1}`}>
                        <button type="button" className="pill" onClick={() => ok(spot)} disabled={playing}>
                          ok
                        </button>
                        {spot.asks
                          .filter((a) => !asked(spot, a.question))
                          .map((a) => (
                            <button key={a.id} type="button" className="demo-chip" onClick={() => ask(spot, a.id)} disabled={playing}>
                              Ask: {a.question}
                            </button>
                          ))}
                        {spot.suggest && !suggested(spot) ? (
                          <button type="button" className="demo-chip" onClick={() => suggest(spot)} disabled={playing}>
                            Suggest a change: {spot.suggest.text.replace(/:$/, "")}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {slack.length ? (
            <div className="demo-threads">
              <div className="pr-mock-head">
                <strong>Slack</strong>
                <span className="muted">Vera answering @ines about the design call</span>
              </div>
              <div className="demo-thread">
                <ol className="demo-chat">
                  {slack.map((c, i) => (
                    <ChatLine key={i} chat={c} />
                  ))}
                </ol>
              </div>
            </div>
          ) : null}
        </section>

        <aside className="demo-run" aria-label="The run">
          <div className="demo-run-head">
            <p className="pr-mock-label">Run · demo-482</p>
            <p className="mono muted">Claude Sonnet 5.5 · read-only tools</p>
          </div>
          <ul className="demo-agents">
            {AGENTS.map((a) => (
              <li key={a.id} className={`demo-agent is-${status(a.id)}`}>
                <span className="demo-agent-dot" aria-hidden="true" />
                {a.name} <span className="muted">· {a.job}</span>
                <span className="sr-only"> ({status(a.id)})</span>
              </li>
            ))}
          </ul>
          <ol className="demo-log" ref={logRef} aria-label="Steps">
            {events.length === 0 ? <li className="muted">Steps appear here as each agent works.</li> : null}
            {events.map((e, i) => {
              if (e.type === "agent.start")
                return (
                  <li key={i} className="demo-log-agent">
                    {AGENTS.find((a) => a.id === e.agent)?.name ?? "Sign-off"}: {e.task}
                  </li>
                );
              if (e.type === "tool.call")
                return (
                  <li key={i} className="demo-step">
                    <span>
                      <span className="mono">{e.tool}</span>
                      <span className="muted"> {e.summary}</span>
                    </span>
                    <span className="mono muted demo-log-time">{e.latencyMs} ms</span>
                  </li>
                );
              if (e.type === "model.call")
                return (
                  <li key={i} className="demo-step">
                    <span>
                      <span className="mono">model</span>
                      <span className="muted">
                        {" "}
                        {k(e.inputTokens + e.cacheReadTokens)} in · {k(e.outputTokens)} out · {usd(e.costUsd)}
                      </span>
                    </span>
                    <span className="mono muted demo-log-time">{secs(e.latencyMs)}</span>
                  </li>
                );
              if (e.type === "rule.eval")
                return (
                  <li key={i}>
                    <span className="mono">rule</span>
                    <span className="muted">
                      {" "}
                      {e.rule}: {e.detail}
                    </span>
                  </li>
                );
              if (e.type === "chat")
                return (
                  <li key={i}>
                    <span className="mono">{e.via}</span>
                    <span className="muted"> {e.who === "@vera" ? "@vera answered" : `${e.who === "@you" ? "you" : e.who}: ${e.text.split("\n")[0]!.slice(0, 48)}`}</span>
                  </li>
                );
              if (e.type === "signoff")
                return (
                  <li key={i}>
                    <span className="mono">sign-off</span>
                    <span className="muted">
                      {" "}
                      {e.role} {e.who} {e.status === "approved" ? "signed off" : "asked"}
                    </span>
                  </li>
                );
              return null;
            })}
          </ol>
          <dl className="demo-totals">
            <div>
              <dt>Tool calls</dt>
              <dd>
                <DotNumber value={String(sums.toolCalls)} />
              </dd>
            </div>
            <div>
              <dt>Model calls</dt>
              <dd>
                <DotNumber value={String(sums.modelCalls)} />
              </dd>
            </div>
            <div>
              <dt>Tokens</dt>
              <dd>
                <DotNumber value={String(k(sums.inputTokens + sums.outputTokens))} />
              </dd>
            </div>
            <div>
              <dt>Cost</dt>
              <dd>
                <DotNumber value={String(usd(sums.costUsd))} />
              </dd>
            </div>
          </dl>
        </aside>
      </div>

      {phase === "done" ? (
        <div className="demo-done">
          <p>
            <strong>Signed off.</strong> You checked {SPOTS.length} spots, {SPOT_LINES} of {CHANGED} changed lines, and the walkthrough covered the
            rest. Vera&apos;s part cost {usd(sums.costUsd)} across {sums.modelCalls} model calls.
          </p>
          <button type="button" className="pill is-quiet" onClick={restart}>
            Watch it again
          </button>
        </div>
      ) : null}
    </div>
  );
}

function ChatLine({ chat }: { chat: Chat }) {
  const vera = chat.who === "@vera";
  const [first, ...code] = chat.text.split("\n");
  return (
    <li className={`demo-msg${vera ? " is-vera" : ""}`}>
      <span className="demo-msg-avatar" aria-hidden="true">
        {vera ? <Mark size={14} /> : chat.who.slice(1, 2).toUpperCase()}
      </span>
      <div>
        <p className="demo-msg-who">{chat.who === "@you" ? "You" : chat.who}</p>
        <p>{first}</p>
        {code.length ? (
          <pre className="demo-diff demo-suggestion" aria-label="Suggested change">
            {code.map((line) => (
              <span key={line} className="is-add">
                {line}
              </span>
            ))}
          </pre>
        ) : null}
        {chat.refs?.length ? (
          <p className="demo-refs">
            {chat.refs.map((r) => (
              <span key={r} className="mono">
                {r}
              </span>
            ))}
          </p>
        ) : null}
      </div>
    </li>
  );
}

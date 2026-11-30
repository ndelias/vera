"use client";

import { useEffect, useRef, useState } from "react";
import { CrossMorph } from "./CrossMorph";
import { useMotion, useOnScreen } from "@/lib/motion";

// The four steps, one at a time: the icon on the left breaks apart into
// the next step's every few seconds while the section is on screen.
// Choosing a step stops the advance. Every open row is as tall as the
// longest description, so the section never changes height as they take
// turns (Nahuel's call, 30 Nov 2026).

type Agent = { name: string; job: string; body: string; icon: string };

const ADVANCE_MS = 3500;

export function AgentsShowcase({ agents }: { agents: Agent[] }) {
  const [active, setActive] = useState(0);
  const [chosen, setChosen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const motion = useMotion();
  const onScreen = useOnScreen(root);
  const bodies = useRef<(HTMLSpanElement | null)[]>([]);
  const [tallest, setTallest] = useState<number | null>(null);

  // The longest description's height, again whenever the width changes the wrapping.
  useEffect(() => {
    const list = root.current;
    if (!list) return;
    const measure = () => setTallest(Math.max(0, ...bodies.current.map((b) => b?.scrollHeight ?? 0)));
    measure();
    // The fonts swap in after the first paint and can change the text's height without resizing anything.
    document.fonts?.ready.then(measure).catch(() => {});
    const ro = new ResizeObserver(measure);
    ro.observe(list);
    return () => ro.disconnect();
  }, [agents]);

  useEffect(() => {
    if (!motion || !onScreen || chosen) return;
    const id = window.setTimeout(() => setActive((a) => (a + 1) % agents.length), ADVANCE_MS);
    return () => window.clearTimeout(id);
  }, [active, agents.length, chosen, motion, onScreen]);

  const agent = agents[active]!;
  return (
    <div
      ref={root}
      className={`agents-showcase${tallest ? " is-measured" : ""}`}
      style={tallest ? ({ "--agent-body-h": `${tallest}px` } as React.CSSProperties) : undefined}
    >
      <div className="agents-stage">
        <CrossMorph icon={agent.icon} still={!motion} label={`${agent.name}: ${agent.job}`} />
      </div>
      <ol className="agents-list">
        {agents.map((a, i) => (
          <li key={a.name}>
            <button
              type="button"
              className="agent-row"
              aria-current={i === active || undefined}
              onClick={() => {
                setActive(i);
                setChosen(true);
              }}
            >
              <span className="agent-index">{String(i + 1).padStart(2, "0")}</span>
              <span className="agent-text">
                <span className="agent-name">{a.name}</span>
                <span className="agent-job">{a.job}</span>
                <span className="agent-body"><span ref={(el) => { bodies.current[i] = el; }}>{a.body}</span></span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

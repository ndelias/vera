"use client";

import { useEffect, useRef } from "react";
import { useMotion, useOnScreen } from "@/lib/motion";

// The launch clip: Vera on a real pull request, then in Slack. It plays muted while it's on
// screen and pauses when it leaves. With motion off (reduced motion or the footer's Pause) it
// waits for the play button. Once someone pauses it themselves, it stays paused.

export function LaunchClip() {
  const video = useRef<HTMLVideoElement>(null);
  const motion = useMotion();
  const onScreen = useOnScreen(video);
  const ourPause = useRef(false);
  const theirPause = useRef(false);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (motion && onScreen && !theirPause.current && !v.ended) {
      v.play().catch(() => {});
    } else if (!v.paused && (!onScreen || !motion)) {
      ourPause.current = true;
      v.pause();
    }
  }, [motion, onScreen]);

  return (
    <figure className="launch-clip">
      <video
        ref={video}
        controls
        muted
        playsInline
        preload="none"
        width={1920}
        height={1080}
        poster="/media/launch-poster.webp"
        aria-label="Vera's comment on a pull request: what the change does, who signs off, and five spots to verify. One spot opens as a thread on its lines for the person who owns it, the same review shows in Slack, and a design thread shows a heading before and after."
        onPlay={() => {
          theirPause.current = false;
        }}
        onPause={(e) => {
          if (!ourPause.current && !e.currentTarget.ended) theirPause.current = true;
          ourPause.current = false;
        }}
      >
        <source src="/media/launch.mp4" type="video/mp4" />
      </video>
      <figcaption className="muted">
        Vera on real pull requests, on GitHub and in Slack. 0:46, no sound.{" "}
        <a href="https://github.com/ndelias/nahueldelias.com/pull/75">See this pull request on GitHub</a>.
      </figcaption>
    </figure>
  );
}

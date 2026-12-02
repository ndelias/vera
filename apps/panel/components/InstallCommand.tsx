"use client";

import { useEffect, useRef, useState } from "react";

/** A command to copy, with a button that says when it's copied. Without the clipboard (an old
 * browser, a page not served over https), the text is still there to select. */
export function InstallCommand({ command, label = "Copy" }: { command: string; label?: string }) {
  // "copied", or "select" when the browser won't let the page copy (then the command is selected for the visitor).
  const [state, setState] = useState<"idle" | "copied" | "select">("idle");
  const code = useRef<HTMLElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(command);
      setState("copied");
    } catch {
      const range = document.createRange();
      if (code.current) {
        range.selectNodeContents(code.current);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(range);
      }
      setState("select");
    }
    timer.current = setTimeout(() => setState("idle"), 2400);
  };
  return (
    <div className="install-cmd">
      <code ref={code}>
        <span className="install-cmd-prompt" aria-hidden="true">$ </span>
        {command}
      </code>
      <button type="button" onClick={copy} aria-label={`Copy: ${command}`}>
        {state === "copied" ? "Copied" : state === "select" ? "Selected" : label}
      </button>
      <span className="sr-only" aria-live="polite">
        {state === "copied" ? "Copied to the clipboard" : state === "select" ? "Couldn't copy here: the command is selected, so press Copy on your keyboard" : ""}
      </span>
    </div>
  );
}

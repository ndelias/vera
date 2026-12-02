"use client";

import { useState } from "react";

/** A command to copy, with a button that says when it's copied. Without the clipboard (an old
 * browser, a page not served over https), the text is still there to select. */
export function InstallCommand({ command, label = "Copy" }: { command: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="install-cmd">
      <code>
        <span className="install-cmd-prompt" aria-hidden="true">$ </span>
        {command}
      </code>
      <button type="button" onClick={copy} aria-label={`Copy: ${command}`}>
        {copied ? "Copied" : label}
      </button>
      <span className="sr-only" aria-live="polite">{copied ? "Copied to the clipboard" : ""}</span>
    </div>
  );
}

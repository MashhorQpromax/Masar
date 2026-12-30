"use client";

import { useState, useTransition } from "react";
import { followError } from "@/copy/follow";
import type { FollowAnswer } from "../actions";

/**
 * One choice kept as it is picked: who a request is with, or which broker follows it. The phone's
 * own list opens, and the pick is saved without a button. A pick that was refused goes back to what
 * it was, with the reason under it.
 */
export function Pick({ label, value, options, send }: { label: string; value: string; options: { value: string; label: string }[]; send: (value: string) => Promise<FollowAnswer> }) {
  const [now, setNow] = useState(value);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, start] = useTransition();

  function pick(next: string) {
    const before = now;
    setNow(next);
    setFailed(null);
    start(async () => {
      const answer = await send(next);
      if (answer.error) {
        setNow(before);
        setFailed(answer.error);
      }
    });
  }

  return (
    <div className="fa-pick" aria-busy={busy}>
      <label>
        <span>{label}</span>
        <select value={now} onChange={(event) => pick(event.target.value)} disabled={busy}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {failed && (
        <p key={failed} role="alert" className="fa-error">
          {followError(failed)}
        </p>
      )}
    </div>
  );
}

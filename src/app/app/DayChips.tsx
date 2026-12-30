"use client";

import type { KeyboardEvent } from "react";
import { dueText } from "@/copy/follow";

/** Return in a one-line field closes the keyboard. Saving stays with the button, where the day is in view. */
export function noSubmit(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key !== "Enter") return;
  event.preventDefault();
  event.currentTarget.blur();
}

/** The day of the next follow-up: the usual ones as one tap each, and the phone's own calendar for any other. */
export function DayChips({ today, days, due, onPick }: { today: string; days: { day: string; label: string }[]; due: string; onPick: (day: string) => void }) {
  const listed = days.some((choice) => choice.day === due);
  return (
    <div className="fa-chips" role="group" aria-label="موعد المتابعة القادمة">
      {days.map((choice) => (
        <button key={choice.day} type="button" className="fa-chip" aria-pressed={due === choice.day} onClick={() => onPick(choice.day)}>
          {choice.label}
        </button>
      ))}
      <label className="fa-chip fa-chip--date" data-on={(!listed && !!due) || undefined}>
        <span>{!listed && due ? dueText(due, today) : "يوم آخر"}</span>
        <input type="date" min={today} value={listed ? "" : due} onChange={(event) => event.target.value && onPick(event.target.value)} aria-label="يوم آخر" />
      </label>
      <input type="hidden" name="due" value={due} />
    </div>
  );
}

"use client";

import { useActionState, useState } from "react";
import { dueText, FOLLOW_EVENT, FOLLOW_STATE, followError } from "@/copy/follow";
import { AFTER_EVENT, FOLLOW_EVENTS, FOLLOW_OPEN, followDay, type FollowEvent, type FollowOpen } from "@/domain/follow";
import { SubmitButton } from "@/ui/SubmitButton";
import { saveFollow, type FollowAnswer } from "../actions";
import { DayChips, noSubmit } from "../DayChips";

/**
 * A follow-up in two taps: what happened, then save. The tap fills in where the request now stands,
 * what comes next and when, and each of them can still be changed before saving. What comes next
 * shows only once there is something to save, and the bar above the button says it in a line, so a
 * person who never scrolls still sees what the save leaves behind.
 */
export function FollowForm({
  clientId,
  state,
  today,
  days,
  broker,
}: {
  clientId: number;
  state: FollowOpen;
  today: string;
  days: { day: string; label: string }[];
  /** The broker who reads what is written for them, and whether their word is the last one, still unanswered. */
  broker: { name: string; waits: boolean } | null;
}) {
  const [answer, send] = useActionState<FollowAnswer, FormData>(saveFollow.bind(null, clientId), {});
  const [event, setEvent] = useState<FollowEvent | null>(null);
  const [said, setSaid] = useState("");
  const [talk, setTalk] = useState(broker?.waits ?? false);
  const [toBroker, setToBroker] = useState("");
  const [stands, setStands] = useState<FollowOpen>(state);
  const [nextStep, setNextStep] = useState("");
  const [due, setDue] = useState(days[0]?.day ?? "");
  const [more, setMore] = useState(false);

  function pick(next: FollowEvent) {
    if (event === next) return setEvent(null);
    setEvent(next);
    setStands(AFTER_EVENT[next].state);
    setNextStep(FOLLOW_EVENT[next].next);
    setDue(followDay(today, AFTER_EVENT[next].days));
  }

  // A follow-up says what comes next. A word for the broker alone is an answer: it goes as it is and changes nothing else.
  const logging = event != null || said.trim().length > 0;
  const ready = logging || toBroker.trim().length > 0;

  return (
    <form action={send}>
      <div className="fa-form">
        <h2 className="fa-group-title">ماذا حدث؟</h2>
        <div className="fa-chips" role="group" aria-label="ماذا حدث">
          {FOLLOW_EVENTS.map((key) => (
            <button key={key} type="button" className="fa-chip" aria-pressed={event === key} onClick={() => pick(key)}>
              {FOLLOW_EVENT[key].label}
            </button>
          ))}
        </div>
        <input type="hidden" name="event" value={event ?? ""} />
        <textarea name="said" className="fa-text" rows={2} maxLength={1000} value={said} onChange={(e) => setSaid(e.target.value)} placeholder={event ? "أضف تفصيلاً إن أردت" : "أو اكتب ما حدث"} aria-label="ما حدث" />

        {broker &&
          (talk ? (
            <div className="fa-when">
              <label className="fa-label" htmlFor="fa-broker">
                {broker.waits ? `ردّك على ${broker.name}` : `كلمة لـ ${broker.name}`}
              </label>
              <textarea id="fa-broker" name="toBroker" className="fa-text" rows={2} maxLength={600} value={toBroker} onChange={(e) => setToBroker(e.target.value)} placeholder="يقرؤها الوسيط في صفحته. ما تكتبه في الأعلى لا يراه." />
            </div>
          ) : (
            <button type="button" className="fa-more" onClick={() => setTalk(true)}>
              اكتب للوسيط
            </button>
          ))}

        {logging && (
          <div className="fa-when">
            <label className="fa-label" htmlFor="fa-next">
              الخطوة القادمة
            </label>
            <input id="fa-next" name="nextStep" className="fa-input" maxLength={160} value={nextStep} onChange={(e) => setNextStep(e.target.value)} onKeyDown={noSubmit} placeholder="مثلاً: الاتصال به" autoComplete="off" enterKeyHint="done" />
            <DayChips today={today} days={days} due={due} onPick={setDue} />
            <button type="button" className="fa-more" aria-expanded={more} onClick={() => setMore(!more)}>
              الحالة: {FOLLOW_STATE[stands]}
            </button>
            {more && (
              <div className="fa-chips" role="group" aria-label="حالة المعاملة">
                {FOLLOW_OPEN.map((key) => (
                  <button key={key} type="button" className="fa-chip" aria-pressed={stands === key} onClick={() => setStands(key)}>
                    {FOLLOW_STATE[key]}
                  </button>
                ))}
              </div>
            )}
            <input type="hidden" name="state" value={stands} />
          </div>
        )}

        {answer.error && (
          <p key={answer.error} role="alert" className="fa-error">
            {followError(answer.error, answer.params)}
          </p>
        )}
      </div>
      {ready && (
        <div className="fa-bar">
          {logging && (
            <p className="fa-bar-note" aria-live="polite">
              القادم: <b>{nextStep.trim() || "بلا خطوة"}</b> · {dueText(due || null, today)}
            </p>
          )}
          <SubmitButton className="btn btn--coral">{logging ? "احفظ المتابعة" : "أرسل للوسيط"}</SubmitButton>
        </div>
      )}
    </form>
  );
}

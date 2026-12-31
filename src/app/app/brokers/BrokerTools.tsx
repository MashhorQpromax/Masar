"use client";

import { useActionState, useState, useTransition } from "react";
import { brokersError } from "@/copy/brokers";
import type { BrokerAccess } from "@/domain/brokers";
import { normalizePhone } from "@/domain/shared/phone";
import { CheckIcon, CopyIcon } from "@/ui/icons";
import { SubmitButton } from "@/ui/SubmitButton";
import { ChatIcon } from "../art";
import { noSubmit } from "../DayChips";
import { editBroker, inviteAgain, switchBroker, tieLoose, type BrokersAnswer } from "./actions";

type Open = "again" | "edit" | null;

/**
 * What the office does about one broker: send them their invitation, start them over with a new
 * one, stop them, or fix their name and mobile. Sending comes first and is one tap; the rest is
 * behind a word each. The office never types or sees a broker's password.
 */
export function BrokerTools({
  broker,
  say,
  invite,
}: {
  broker: { id: number; name: string; phone: string; phoneShown: string; phoneTyped: string; access: BrokerAccess; loose: number };
  /** Where the broker stands with their account, in a sentence. Empty for one that simply works. */
  say: string;
  /** The message that carries the invitation that waits for them, ready for WhatsApp. Null when none waits. */
  invite: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [phone, setPhone] = useState(broker.phoneTyped);
  const [edited, sendEdit] = useActionState<BrokersAnswer, FormData>(async (before, form) => {
    const answer = await editBroker(broker.id, before, form);
    if (answer.done) setOpen(null);
    return answer;
  }, {});

  const { access } = broker;
  const working = access !== "stopped";
  const signedUp = access === "in" || access === "locked";
  const moved = normalizePhone(phone) !== broker.phone;

  function copy() {
    if (!invite) return;
    void navigator.clipboard?.writeText(invite).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2400);
    });
  }

  function run(act: () => Promise<BrokersAnswer>, after?: () => void) {
    setFailed(null);
    start(async () => {
      const answer = await act();
      if (answer.error) setFailed(answer.error);
      else after?.();
    });
  }

  return (
    <>
      {broker.loose > 0 && (
        <button type="button" className="btn btn--navy" disabled={busy} onClick={() => run(() => tieLoose(broker.id))}>
          اربطها به
        </button>
      )}

      {say && (
        <p className="fb-state-line" data-tone={access === "lapsed" || access === "locked" ? "warn" : undefined}>
          {say}
        </p>
      )}

      {access === "invited" && invite && (
        <div className="fa-reach">
          <a className="fa-reach-do" href={`https://wa.me/${broker.phone}?text=${encodeURIComponent(invite)}`} target="_blank" rel="noreferrer">
            <ChatIcon />
            أرسل الدعوة واتساب
            <small className="num">{broker.phoneShown}</small>
          </a>
          <button type="button" className="fa-reach-do" onClick={copy} aria-live="polite">
            {copied ? <CheckIcon size={20} /> : <CopyIcon size={20} />}
            {copied ? "نُسخت" : "انسخ الدعوة"}
          </button>
        </div>
      )}

      {access === "lapsed" && open == null && (
        <button type="button" className="btn btn--coral" disabled={busy} onClick={() => run(() => inviteAgain(broker.id))}>
          جهّز دعوة جديدة
        </button>
      )}

      {open === "again" && (
        <div className="fa-close">
          <p className="fb-warn">كلمة مروره الحالية تتوقف فوراً ويخرج من أجهزته، وتجهز له دعوة يختار منها كلمة جديدة.</p>
          <div className="fa-close-do">
            <button type="button" className="btn btn--ghost" onClick={() => setOpen(null)}>
              تراجع
            </button>
            <button type="button" className="btn btn--coral" disabled={busy} onClick={() => run(() => inviteAgain(broker.id), () => setOpen(null))}>
              جهّز الدعوة
            </button>
          </div>
        </div>
      )}

      {open === "edit" && (
        <form action={sendEdit} className="fa-close">
          <input name="name" className="fa-input" required minLength={2} maxLength={80} defaultValue={broker.name} onKeyDown={noSubmit} aria-label="اسم الوسيط" autoComplete="off" />
          <input name="phone" className="fa-input num" dir="ltr" inputMode="tel" required maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} onKeyDown={noSubmit} placeholder="05" aria-label="جوال الوسيط" autoComplete="off" />
          {moved && <p className="fb-warn">بتغيير الجوال يبدأ من دعوة جديدة ترسلها إلى الرقم الجديد{signedUp ? "، وتتوقف كلمة مروره الحالية" : ""}.</p>}
          {edited.error && (
            <p key={edited.error} role="alert" className="fa-error">
              {brokersError(edited.error)}
            </p>
          )}
          <div className="fa-close-do">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                setPhone(broker.phoneTyped);
                setOpen(null);
              }}
            >
              تراجع
            </button>
            <SubmitButton className="btn btn--navy">احفظ</SubmitButton>
          </div>
        </form>
      )}

      {failed && (
        <p key={failed} role="alert" className="fa-error">
          {brokersError(failed)}
        </p>
      )}

      {open == null && (
        <div className="fb-quiet">
          {signedUp && (
            <button type="button" onClick={() => setOpen("again")}>
              كلمة مرور جديدة
            </button>
          )}
          <button type="button" onClick={() => setOpen("edit")}>
            عدّل
          </button>
          <button type="button" disabled={busy} onClick={() => run(() => switchBroker(broker.id, !working))}>
            {working ? "أوقفه" : "شغّله"}
          </button>
        </div>
      )}
    </>
  );
}

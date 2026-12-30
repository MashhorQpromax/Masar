"use client";

import { useActionState, useState, useTransition } from "react";
import { brokersError } from "@/copy/brokers";
import { CheckIcon, CopyIcon } from "@/ui/icons";
import { SubmitButton } from "@/ui/SubmitButton";
import { ChatIcon } from "../art";
import { noSubmit } from "../DayChips";
import { editBroker, renewLink, switchBroker, tieLoose, type BrokersAnswer } from "./actions";

type Open = "renew" | "edit" | null;

/**
 * What the office does about one broker: send them their link, give them a new one, stop them, or
 * fix their name. Sending comes first and is one tap; the rest is behind a word each.
 */
export function BrokerTools({
  broker,
  url,
  invite,
}: {
  broker: { id: number; name: string; phone: string | null; phoneShown: string; active: boolean; loose: number };
  /** The broker's link in full. Null when it can no longer be shown and a new one is needed. */
  url: string | null;
  /** The message that carries the link, ready for WhatsApp. */
  invite: string | null;
}) {
  const [copied, setCopied] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [edited, sendEdit] = useActionState<BrokersAnswer, FormData>(async (before, form) => {
    const answer = await editBroker(broker.id, before, form);
    if (answer.done) setOpen(null);
    return answer;
  }, {});

  function copy() {
    if (!url) return;
    void navigator.clipboard?.writeText(url).then(() => {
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

      {broker.active && url && invite && (
        <>
          <p className="fb-link">
            <bdi dir="ltr">{url.replace(/^https?:\/\//, "")}</bdi>
          </p>
          <div className="fa-reach">
            <a className="fa-reach-do" href={`https://wa.me/${broker.phone ?? ""}?text=${encodeURIComponent(invite)}`} target="_blank" rel="noreferrer">
              <ChatIcon />
              أرسله واتساب
              {broker.phoneShown && <small className="num">{broker.phoneShown}</small>}
            </a>
            <button type="button" className="fa-reach-do" onClick={copy} aria-live="polite">
              {copied ? <CheckIcon size={20} /> : <CopyIcon size={20} />}
              {copied ? "نُسخ" : "انسخ الرابط"}
            </button>
          </div>
        </>
      )}
      {broker.active && !url && <p className="fb-loose">رابطه لم يعد يُعرض. أصدر له رابطاً جديداً وأرسله.</p>}
      {!broker.active && <p className="fa-none">رابطه متوقف. معاملاته باقية عندك كما هي.</p>}

      {open === "renew" && (
        <div className="fa-close">
          <p className="fb-warn">الرابط الحالي يتوقف فوراً، وتُرسل له الجديد.</p>
          <div className="fa-close-do">
            <button type="button" className="btn btn--ghost" onClick={() => setOpen(null)}>
              تراجع
            </button>
            <button type="button" className="btn btn--coral" disabled={busy} onClick={() => run(() => renewLink(broker.id), () => setOpen(null))}>
              أصدر رابطاً جديداً
            </button>
          </div>
        </div>
      )}

      {open === "edit" && (
        <form action={sendEdit} className="fa-close">
          <input name="name" className="fa-input" required minLength={2} maxLength={80} defaultValue={broker.name} onKeyDown={noSubmit} aria-label="اسم الوسيط" autoComplete="off" />
          <input name="phone" className="fa-input num" dir="ltr" inputMode="tel" maxLength={30} defaultValue={broker.phoneShown} onKeyDown={noSubmit} placeholder="05" aria-label="جوال الوسيط" autoComplete="off" />
          {edited.error && (
            <p key={edited.error} role="alert" className="fa-error">
              {brokersError(edited.error)}
            </p>
          )}
          <div className="fa-close-do">
            <button type="button" className="btn btn--ghost" onClick={() => setOpen(null)}>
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
          {broker.active && (
            <button type="button" onClick={() => setOpen("renew")}>
              رابط جديد
            </button>
          )}
          <button type="button" onClick={() => setOpen("edit")}>
            عدّل
          </button>
          <button type="button" disabled={busy} onClick={() => run(() => switchBroker(broker.id, !broker.active))}>
            {broker.active ? "أوقفه" : "شغّله"}
          </button>
        </div>
      )}
    </>
  );
}

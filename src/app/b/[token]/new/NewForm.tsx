"use client";

import { useActionState, useState, type KeyboardEvent } from "react";
import { brokerError } from "@/copy/brokers";
import { FOLLOW_KIND } from "@/copy/follow";
import { groupDigits, numberText } from "@/copy/format";
import { FOLLOW_KINDS, type FollowKind } from "@/domain/follow";
import { SubmitButton } from "@/ui/SubmitButton";
import { submitRequest, type BrokerAnswer } from "../actions";

/** Return in a one-line field closes the keyboard. Sending stays with the button. */
function noSubmit(event: KeyboardEvent<HTMLInputElement>): void {
  if (event.key !== "Enter") return;
  event.preventDefault();
  event.currentTarget.blur();
}

/** A request as a broker knows it when it reaches them: who, what they ask, and whatever else is known. */
export function NewForm({ token }: { token: string }) {
  const [answer, send] = useActionState<BrokerAnswer, FormData>(submitRequest.bind(null, token), {});
  const [name, setName] = useState("");
  const [said, setSaid] = useState("");
  const [kind, setKind] = useState<FollowKind | null>(null);
  const [amount, setAmount] = useState("");
  const [city, setCity] = useState("");
  const [phone, setPhone] = useState("");

  return (
    <form action={send}>
      <div className="fa-form fa-form--new">
        <label className="fa-label" htmlFor="fb-name">
          العميل
        </label>
        <input id="fb-name" name="name" className="fa-input" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={noSubmit} placeholder="اسمه، أو عنوان للمعاملة" autoComplete="off" enterKeyHint="next" autoFocus />

        <label className="fa-label" htmlFor="fb-said">
          ماذا يطلب؟
        </label>
        <textarea id="fb-said" name="said" className="fa-text" rows={3} required maxLength={1000} value={said} onChange={(e) => setSaid(e.target.value)} placeholder="مثال: موظف حكومي يريد تمويلاً بضمان أرض في جدة" />

        <p className="fa-label">نوع التمويل</p>
        <div className="fa-chips" role="group" aria-label="نوع التمويل">
          {FOLLOW_KINDS.map((key) => (
            <button key={key} type="button" className="fa-chip" aria-pressed={kind === key} onClick={() => setKind(kind === key ? null : key)}>
              {FOLLOW_KIND[key]}
            </button>
          ))}
        </div>
        <input type="hidden" name="kind" value={kind ?? ""} />

        <div className="fa-two">
          <div>
            <label className="fa-label" htmlFor="fb-amount">
              المبلغ، ريال
            </label>
            <input id="fb-amount" name="amount" className="fa-input num" dir="ltr" inputMode="numeric" value={groupDigits(amount)} onChange={(e) => setAmount(numberText(e.target.value))} onKeyDown={noSubmit} autoComplete="off" />
          </div>
          <div>
            <label className="fa-label" htmlFor="fb-city">
              المدينة
            </label>
            <input id="fb-city" name="city" className="fa-input" maxLength={60} value={city} onChange={(e) => setCity(e.target.value)} onKeyDown={noSubmit} autoComplete="off" />
          </div>
        </div>

        <label className="fa-label" htmlFor="fb-phone">
          جوال العميل، إن أردت
        </label>
        <input id="fb-phone" name="phone" className="fa-input num" dir="ltr" inputMode="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} onKeyDown={noSubmit} placeholder="05" autoComplete="off" />

        {answer.error && (
          <p key={answer.error} role="alert" className="fa-error">
            {brokerError(answer.error)}
          </p>
        )}
      </div>
      <div className="fa-bar">
        <SubmitButton className="btn btn--coral" disabled={name.trim().length < 2 || said.trim().length < 3}>
          ارفع المعاملة
        </SubmitButton>
      </div>
    </form>
  );
}

"use client";

import { useActionState, useState } from "react";
import { brokersError } from "@/copy/brokers";
import { SubmitButton } from "@/ui/SubmitButton";
import { noSubmit } from "../DayChips";
import { addBroker, type BrokersAnswer } from "./actions";

/** A new broker: a name is enough. The mobile is only where the link is sent to. */
export function AddBroker({ first }: { first: boolean }) {
  const [answer, send] = useActionState<BrokersAnswer, FormData>(addBroker, {});
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  return (
    <form action={send} className="fa-form fa-form--new fb-add">
      <label className="fa-label" htmlFor="fb-new-name">
        {first ? "أول وسيط" : "وسيط جديد"}
      </label>
      <input id="fb-new-name" name="name" className="fa-input" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={noSubmit} placeholder="اسمه، أو اسم مكتبه" autoComplete="off" enterKeyHint="next" autoFocus={!first} />
      <label className="fa-label" htmlFor="fb-new-phone">
        جواله، إن أردت
      </label>
      <input id="fb-new-phone" name="phone" className="fa-input num" dir="ltr" inputMode="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} onKeyDown={noSubmit} placeholder="05" autoComplete="off" />
      {answer.error && (
        <p key={answer.error} role="alert" className="fa-error">
          {brokersError(answer.error)}
        </p>
      )}
      <SubmitButton className="btn btn--coral" disabled={name.trim().length < 2}>
        أضفه وأصدر رابطه
      </SubmitButton>
    </form>
  );
}

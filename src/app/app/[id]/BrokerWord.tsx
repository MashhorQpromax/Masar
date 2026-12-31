"use client";

import { useActionState, useState } from "react";
import { followError } from "@/copy/follow";
import { SubmitButton } from "@/ui/SubmitButton";
import { saveFollow, type FollowAnswer } from "../actions";

/**
 * A word for the broker of a closed request, which stays closed. It is how the office answers a
 * broker who wrote about a request after it ended. When the broker's word is the last one the box is
 * already open; otherwise it waits behind a word, since most closed requests need nothing said.
 */
export function BrokerWord({ clientId, broker }: { clientId: number; broker: { name: string; waits: boolean } }) {
  const [answer, send] = useActionState<FollowAnswer, FormData>(saveFollow.bind(null, clientId), {});
  const [open, setOpen] = useState(broker.waits);
  const [said, setSaid] = useState("");

  if (!open) {
    return (
      <button type="button" className="fa-more fa-more--alone" onClick={() => setOpen(true)}>
        اكتب للوسيط
      </button>
    );
  }
  return (
    <form action={send} className="fa-form fa-form--word">
      <label className="fa-label" htmlFor="fa-broker">
        {broker.waits ? `ردّك على ${broker.name}` : `كلمة لـ ${broker.name}`}
      </label>
      <textarea id="fa-broker" name="toBroker" className="fa-text" rows={2} maxLength={600} value={said} onChange={(e) => setSaid(e.target.value)} placeholder="يقرؤها الوسيط في صفحته، وتبقى المعاملة مقفلة." />
      {answer.error && (
        <p key={answer.error} role="alert" className="fa-error">
          {followError(answer.error, answer.params)}
        </p>
      )}
      <SubmitButton className="btn btn--coral" disabled={said.trim().length === 0}>
        أرسل للوسيط
      </SubmitButton>
    </form>
  );
}

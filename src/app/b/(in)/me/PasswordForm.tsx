"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { brokerDoorError } from "@/copy/brokers";
import { PASSWORD_MIN } from "@/domain/auth";
import { CheckIcon } from "@/ui/icons";
import { SubmitButton } from "@/ui/SubmitButton";
import { PassBox } from "../../PassBox";
import { changePassword, type BrokerAnswer } from "../actions";

/** A broker changes their own password: the one they have, then the new one. Their other devices are signed out. */
export function PasswordForm({ phone }: { phone: string }) {
  const [answer, send] = useActionState<BrokerAnswer, FormData>(changePassword, {});
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const seen = useRef(answer);

  // A password that was kept leaves the boxes. One that was refused stays to be fixed.
  useEffect(() => {
    if (answer !== seen.current && answer.done) {
      setCurrent("");
      setNext("");
    }
    seen.current = answer;
  }, [answer]);

  const typed = [...next].length;
  return (
    <form action={send} className="fa-form fa-form--new fb-door">
      <input type="text" name="username" autoComplete="username" value={phone} readOnly hidden />
      <label className="fa-label" htmlFor="fb-me-current">
        كلمة المرور الحالية
      </label>
      <PassBox id="fb-me-current" name="current" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} enterKeyHint="next" />
      <label className="fa-label" htmlFor="fb-me-next">
        كلمة المرور الجديدة
      </label>
      <PassBox id="fb-me-next" name="next" autoComplete="new-password" required minLength={PASSWORD_MIN} value={next} onChange={(e) => setNext(e.target.value)} aria-describedby="fb-me-next-hint" enterKeyHint="go" />
      <p id="fb-me-next-hint" className="fb-hint" data-ok={typed >= PASSWORD_MIN || undefined}>
        {typed >= PASSWORD_MIN ? (
          <>
            <CheckIcon size={16} />
            طولها كافٍ.
          </>
        ) : typed > 0 ? (
          `عشر خانات على الأقل. بقي ${PASSWORD_MIN - typed}.`
        ) : (
          "عشر خانات على الأقل."
        )}
      </p>
      {answer.error && (
        <p key={answer.error} role="alert" className="fa-error">
          {brokerDoorError(answer.error, "save")}
        </p>
      )}
      {answer.done && !current && !next && (
        <p role="status" className="fb-done">
          <CheckIcon size={18} />
          تغيّرت كلمة مرورك، وخرجت أجهزتك الأخرى.
        </p>
      )}
      <SubmitButton className="btn btn--navy" disabled={!current || typed < PASSWORD_MIN}>
        غيّر كلمة المرور
      </SubmitButton>
    </form>
  );
}

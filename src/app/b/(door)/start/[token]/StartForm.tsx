"use client";

import { useActionState, useState } from "react";
import { brokerDoorError } from "@/copy/brokers";
import { PASSWORD_MIN } from "@/domain/auth";
import { CheckIcon } from "@/ui/icons";
import { SubmitButton } from "@/ui/SubmitButton";
import { PassBox } from "../../../PassBox";
import { choosePassword } from "../../actions";

/**
 * The one thing an invitation asks for: a password. The mobile goes along unseen, so a phone that
 * offers to remember the password keeps it under the number its broker signs in with.
 */
export function StartForm({ token, phone }: { token: string; phone: string }) {
  const [answer, send] = useActionState(choosePassword.bind(null, token), undefined);
  const [password, setPassword] = useState("");
  const typed = [...password].length;
  const enough = typed >= PASSWORD_MIN;
  return (
    <form action={send} className="fa-form fa-form--new fb-door">
      <input type="text" name="username" autoComplete="username" value={phone} readOnly hidden />
      <label className="fa-label" htmlFor="fb-new-password">
        كلمة المرور
      </label>
      <PassBox id="fb-new-password" name="password" autoComplete="new-password" required minLength={PASSWORD_MIN} value={password} onChange={(e) => setPassword(e.target.value)} aria-describedby="fb-new-password-hint" enterKeyHint="go" autoFocus />
      <div className="fb-meter" data-full={enough || undefined} aria-hidden="true">
        <i style={{ inlineSize: `${Math.min(typed / PASSWORD_MIN, 1) * 100}%` }} />
      </div>
      <p id="fb-new-password-hint" className="fb-hint" data-ok={enough || undefined}>
        {enough ? (
          <>
            <CheckIcon size={16} />
            طولها كافٍ.
          </>
        ) : typed > 0 ? (
          `عشر خانات على الأقل. بقي ${PASSWORD_MIN - typed}.`
        ) : (
          "عشر خانات على الأقل، ولا تستعملها في مكان آخر."
        )}
      </p>
      {answer?.error && (
        <p key={answer.error} role="alert" className="fa-error">
          {brokerDoorError(answer.error, "save")}
        </p>
      )}
      <SubmitButton className="btn btn--coral" disabled={!enough}>
        احفظها وادخل
      </SubmitButton>
    </form>
  );
}

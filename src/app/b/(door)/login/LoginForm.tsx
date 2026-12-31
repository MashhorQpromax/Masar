"use client";

import { useActionState, useState } from "react";
import { brokerDoorError } from "@/copy/brokers";
import { SubmitButton } from "@/ui/SubmitButton";
import { PassBox } from "../../PassBox";
import { enter } from "../actions";

/** A broker's way in: the mobile the office has for them, and the password they chose. */
export function LoginForm({ demo }: { demo: boolean }) {
  const [answer, send] = useActionState(enter, undefined);
  const [phone, setPhone] = useState("");
  return (
    <form action={send} className="fa-form fa-form--new fb-door">
      <label className="fa-label" htmlFor="fb-in-phone">
        رقم الجوال
      </label>
      <input id="fb-in-phone" name="phone" className="fa-input num" dir="ltr" inputMode="tel" autoComplete="username" maxLength={30} required={!demo} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="05" enterKeyHint="next" />
      <label className="fa-label" htmlFor="fb-in-password">
        كلمة المرور
      </label>
      <PassBox id="fb-in-password" name="password" autoComplete="current-password" required={!demo} enterKeyHint="go" />
      {answer?.error && (
        <p key={answer.error} role="alert" className="fa-error">
          {brokerDoorError(answer.error)}
        </p>
      )}
      <SubmitButton className="btn btn--coral">ادخل</SubmitButton>
      {demo && <p className="fb-door-demo">عرض تجريبي: اضغط «ادخل» لفتح صفحة وسيط من البيانات التجريبية.</p>}
    </form>
  );
}

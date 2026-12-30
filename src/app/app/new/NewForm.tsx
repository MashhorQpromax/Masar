"use client";

import { useActionState, useState } from "react";
import { FOLLOW_KIND, followError } from "@/copy/follow";
import { groupDigits, numberText } from "@/copy/format";
import { FOLLOW_KINDS, type FollowKind } from "@/domain/follow";
import { SubmitButton } from "@/ui/SubmitButton";
import { addRequest, type FollowAnswer } from "../actions";
import { DayChips, noSubmit } from "../DayChips";

/** A request as it arrives: a name is enough, and the rest is written when it is known. */
export function NewForm({ today, days }: { today: string; days: { day: string; label: string }[] }) {
  const [answer, send] = useActionState<FollowAnswer, FormData>(addRequest, {});
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [kind, setKind] = useState<FollowKind | null>(null);
  const [amount, setAmount] = useState("");
  const [source, setSource] = useState("");
  const [city, setCity] = useState("");
  const [said, setSaid] = useState("");
  const [nextStep, setNextStep] = useState("التواصل مع العميل");
  const [due, setDue] = useState(days[0]?.day ?? "");

  return (
    <form action={send}>
      <div className="fa-form fa-form--new">
        <label className="fa-label" htmlFor="fa-name">
          العميل
        </label>
        <input id="fa-name" name="name" className="fa-input" required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={noSubmit} placeholder="الاسم، أو ما يُعرف به" autoComplete="off" enterKeyHint="next" autoFocus />

        <label className="fa-label" htmlFor="fa-phone">
          الجوال
        </label>
        <input id="fa-phone" name="phone" className="fa-input num" dir="ltr" inputMode="tel" maxLength={30} value={phone} onChange={(e) => setPhone(e.target.value)} onKeyDown={noSubmit} placeholder="05" autoComplete="off" />

        <p className="fa-label">المطلوب</p>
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
            <label className="fa-label" htmlFor="fa-amount">
              المبلغ، ريال
            </label>
            <input id="fa-amount" name="amount" className="fa-input num" dir="ltr" inputMode="numeric" value={groupDigits(amount)} onChange={(e) => setAmount(numberText(e.target.value))} onKeyDown={noSubmit} autoComplete="off" />
          </div>
          <div>
            <label className="fa-label" htmlFor="fa-city">
              المدينة
            </label>
            <input id="fa-city" name="city" className="fa-input" maxLength={60} value={city} onChange={(e) => setCity(e.target.value)} onKeyDown={noSubmit} autoComplete="off" />
          </div>
        </div>

        <label className="fa-label" htmlFor="fa-source">
          عن طريق
        </label>
        <input id="fa-source" name="source" className="fa-input" maxLength={80} value={source} onChange={(e) => setSource(e.target.value)} onKeyDown={noSubmit} placeholder="الوسيط أو من أرسلها" autoComplete="off" />

        <label className="fa-label" htmlFor="fa-said">
          ما يطلبه
        </label>
        <textarea id="fa-said" name="said" className="fa-text" rows={2} maxLength={1000} value={said} onChange={(e) => setSaid(e.target.value)} />

        <label className="fa-label" htmlFor="fa-step">
          الخطوة القادمة
        </label>
        <input id="fa-step" name="nextStep" className="fa-input" maxLength={160} value={nextStep} onChange={(e) => setNextStep(e.target.value)} onKeyDown={noSubmit} autoComplete="off" />
        <DayChips today={today} days={days} due={due} onPick={setDue} />

        {answer.error && (
          <p key={answer.error} role="alert" className="fa-error">
            {followError(answer.error, answer.params)}
          </p>
        )}
      </div>
      <div className="fa-bar">
        <SubmitButton className="btn btn--coral" disabled={name.trim().length < 2}>
          أضفها للمتابعة
        </SubmitButton>
      </div>
    </form>
  );
}

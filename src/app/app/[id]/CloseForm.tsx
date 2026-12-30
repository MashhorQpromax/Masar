"use client";

import { useActionState, useState } from "react";
import { followError } from "@/copy/follow";
import { SubmitButton } from "@/ui/SubmitButton";
import { endFollow, type FollowAnswer } from "../actions";

const WHY = ["العميل لم يرد", "العميل انسحب", "لم يكتمل الملف", "لا تمويل يناسبه"];

/** Closing a request takes its outcome and a word why. The word is what the next person reads. */
export function CloseForm({ clientId, broker }: { clientId: number; /** The broker who follows the request, who is told in a word of their own. */ broker: string | null }) {
  const [answer, send] = useActionState<FollowAnswer, FormData>(endFollow.bind(null, clientId), {});
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<"lost" | "won">("lost");
  const [reason, setReason] = useState("");

  if (!open) {
    return (
      <button type="button" className="fa-close-open" onClick={() => setOpen(true)}>
        أقفل المعاملة
      </button>
    );
  }
  return (
    <form action={send} className="fa-close">
      <div className="fa-seg" role="group" aria-label="نتيجة المعاملة">
        <button type="button" aria-pressed={outcome === "lost"} onClick={() => setOutcome("lost")}>
          لم تنجح
        </button>
        <button
          type="button"
          aria-pressed={outcome === "won"}
          onClick={() => {
            setOutcome("won");
            // A reason picked for a request that failed is not how one that succeeded ended.
            if (WHY.includes(reason)) setReason("");
          }}
        >
          تمّت
        </button>
      </div>
      <input type="hidden" name="outcome" value={outcome} />
      {outcome === "lost" && (
        <div className="fa-chips" role="group" aria-label="السبب">
          {WHY.map((why) => (
            <button key={why} type="button" className="fa-chip" aria-pressed={reason === why} onClick={() => setReason(why)}>
              {why}
            </button>
          ))}
        </div>
      )}
      <input name="reason" className="fa-input" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={outcome === "lost" ? "السبب" : "كيف انتهت؟ مثلاً: صُرف التمويل"} aria-label="السبب" autoComplete="off" />
      {broker && <input name="toBroker" className="fa-input" maxLength={600} placeholder={`كلمة لـ ${broker}، إن أردت. السبب لا يراه.`} aria-label="كلمة للوسيط" autoComplete="off" />}
      {answer.error && (
        <p key={answer.error} role="alert" className="fa-error">
          {followError(answer.error, answer.params)}
        </p>
      )}
      <div className="fa-close-do">
        <button type="button" className="btn btn--ghost" onClick={() => setOpen(false)}>
          تراجع
        </button>
        <SubmitButton className="btn btn--navy" disabled={reason.trim().length < 3}>
          أقفلها
        </SubmitButton>
      </div>
    </form>
  );
}

"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { brokerError } from "@/copy/brokers";
import { PaperUpload } from "@/ui/PaperUpload";
import { SendIcon } from "../../art";
import { sayToOffice, sendFile, type BrokerAnswer } from "../../actions";

/**
 * What a broker does on a request, at the thumb: write to the office, or attach a paper. A word goes
 * with one tap; picking files sends them, one after another.
 */
export function Compose({ token, clientId, ended }: { token: string; clientId: number; ended: boolean }) {
  const [answer, send] = useActionState<BrokerAnswer, FormData>(sayToOffice.bind(null, token, clientId), {});
  const [said, setSaid] = useState("");
  const sent = useRef(answer);
  const box = useRef<HTMLTextAreaElement>(null);

  // A word that was kept leaves the box. One that was refused stays to be fixed.
  useEffect(() => {
    if (answer !== sent.current && answer.done) setSaid("");
    sent.current = answer;
  }, [answer]);

  // The box grows with what is typed, up to a few lines, on browsers that do not size a field to its content.
  useEffect(() => {
    const field = box.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [said]);

  return (
    <div className="fa-bar fb-compose">
      {answer.error && (
        <p key={answer.error} role="alert" className="fa-error">
          {brokerError(answer.error)}
        </p>
      )}
      <div className="fb-compose-row">
        <PaperUpload send={sendFile.bind(null, token, clientId)} name="مستنداً لهذه المعاملة" look="clip" error={brokerError} />
        <form action={send} className="fb-write">
          <textarea ref={box} name="said" rows={1} maxLength={1000} value={said} onChange={(e) => setSaid(e.target.value)} placeholder={ended ? "اكتب للمكتب إن استجد شيء" : "اكتب للمكتب، أو أرفق مستنداً"} aria-label="رسالة إلى المكتب" />
          <button type="submit" className="fb-send" disabled={said.trim().length === 0} aria-label="أرسل">
            <SendIcon />
          </button>
        </form>
      </div>
    </div>
  );
}

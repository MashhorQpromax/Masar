"use client";

import { useState, type InputHTMLAttributes } from "react";
import { EyeIcon, EyeOffIcon } from "@/ui/icons";

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className" | "dir">;

/** A password box in the look of a broker's page, with a button that shows what was typed. Passwords read left to right. */
export function PassBox(input: InputProps) {
  const [shown, setShown] = useState(false);
  return (
    <div className="fb-pass">
      <input type={shown ? "text" : "password"} dir="ltr" maxLength={200} autoCapitalize="none" autoCorrect="off" spellCheck={false} {...input} />
      <button type="button" className="field-eye" aria-label={shown ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"} aria-pressed={shown} onClick={() => setShown((now) => !now)}>
        {shown ? <EyeOffIcon /> : <EyeIcon />}
      </button>
    </div>
  );
}

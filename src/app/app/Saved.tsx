"use client";

import { useEffect, useState } from "react";
import { CheckIcon } from "@/ui/icons";

/** Says once that the last thing was saved, then steps aside and takes the word out of the address. */
export function Saved({ text }: { text: string }) {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const url = new URL(window.location.href);
    url.searchParams.delete("saved");
    window.history.replaceState(null, "", url.pathname + url.search);
    const timer = setTimeout(() => setShown(false), 2600);
    return () => clearTimeout(timer);
  }, []);
  return shown ? (
    <p className="fa-toast" role="status">
      <CheckIcon size={18} />
      {text}
    </p>
  ) : null;
}

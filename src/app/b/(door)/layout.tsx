import type { ReactNode } from "react";
import { dataMode } from "@/server/db/client";
import { Mark } from "@/ui/icons";

/** The brokers' door: signing in, and choosing a password from an invitation. Nobody is signed in here and nothing of anyone's is read. */
export default function BrokerDoor({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="fa-top">
        <span className="fa-brand">
          <Mark size={34} />
          مسار
        </span>
        {dataMode() === "demo" && (
          <p className="chip">
            <i className="chip-dot" aria-hidden="true" />
            بيانات تجريبية
          </p>
        )}
      </header>
      <main>{children}</main>
    </>
  );
}

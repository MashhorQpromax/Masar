import Link from "next/link";
import type { ReactNode } from "react";
import { initial } from "@/copy/format";
import { BROKER_ACCOUNT, BROKER_HOME } from "@/domain/brokers";
import { requireBroker } from "@/server/brokers/gate";
import { dataMode } from "@/server/db/client";
import { Mark } from "@/ui/icons";

/**
 * A broker's own requests and nothing else, behind their sign-in. A broker who was stopped, or whose
 * session ran out, finds the door instead of this.
 */
export default async function BrokerIn({ children }: { children: ReactNode }) {
  const broker = await requireBroker();
  return (
    <>
      <header className="fa-top">
        <Link className="fa-brand" href={BROKER_HOME}>
          <Mark size={34} />
          <span>
            مسار
            <small>{broker.name}</small>
          </span>
        </Link>
        <div className="fa-top-side">
          {dataMode() === "demo" && (
            <p className="chip">
              <i className="chip-dot" aria-hidden="true" />
              بيانات تجريبية
            </p>
          )}
          <Link className="fa-me-door" href={BROKER_ACCOUNT} aria-label={`حسابي · ${broker.name}`}>
            {initial(broker.name)}
          </Link>
        </div>
      </header>
      <main>{children}</main>
    </>
  );
}

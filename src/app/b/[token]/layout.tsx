import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { BROKER_TOKEN, brokerPath } from "@/domain/brokers";
import { brokerOf } from "@/server/brokers/gate";
import { dataMode } from "@/server/db/client";
import { Mark } from "@/ui/icons";
import "@/app/app/follow.css";

export const dynamic = "force-dynamic";

/**
 * A link is a key, so the page asks search engines to stay away, hands its address to no other site,
 * and tells a phone that keeps it on the home screen to open on this broker's own page.
 */
export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  return {
    title: "معاملاتي · مسار",
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    ...(BROKER_TOKEN.test(token) ? { manifest: `${brokerPath(token)}/app.webmanifest` } : {}),
  };
}

/**
 * A broker's own side of Masar: their requests and nothing else. A link opens it, with no account and
 * no password. A link that was stopped or replaced finds this page shut.
 */
export default async function BrokerLayout({ children, params }: { children: ReactNode; params: Promise<{ token: string }> }) {
  const { token } = await params;
  const broker = await brokerOf(token);
  return (
    <div className="fa fb">
      <header className="fa-top">
        {broker ? (
          <Link className="fa-brand" href={brokerPath(token)}>
            <Mark size={34} />
            <span>
              مسار
              <small>{broker.name}</small>
            </span>
          </Link>
        ) : (
          <span className="fa-brand">
            <Mark size={34} />
            مسار
          </span>
        )}
        {dataMode() === "demo" && (
          <p className="chip">
            <i className="chip-dot" aria-hidden="true" />
            بيانات تجريبية
          </p>
        )}
      </header>
      <main>
        {broker ? (
          children
        ) : (
          <div className="fa-head">
            <h1 className="fa-title">هذا الرابط متوقف</h1>
            <p className="fa-lede">اطلب رابطاً جديداً من المكتب.</p>
          </div>
        )}
      </main>
    </div>
  );
}

import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/app/app/follow.css";

export const dynamic = "force-dynamic";

/**
 * A broker's side keeps away from search engines, and tells a phone that keeps it on the home
 * screen to open on the broker's own requests.
 */
export const metadata: Metadata = {
  title: "معاملاتي · مسار",
  robots: { index: false, follow: false },
  manifest: "/b/app.webmanifest",
};

/**
 * The brokers' side of Masar, made for a phone. It has two parts under this roof: the door, where a
 * broker signs in or chooses a password from their invitation, and their own requests behind it.
 * Nothing is read here: each part asks who is there by itself.
 */
export default function BrokerSide({ children }: { children: ReactNode }) {
  return <div className="fa fb">{children}</div>;
}

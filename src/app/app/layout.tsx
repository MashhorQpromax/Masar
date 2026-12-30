import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { dayLong } from "@/copy/format";
import { requireActor } from "@/server/auth/actor";
import { Mark } from "@/ui/icons";
import "./follow.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "المتابعة · مسار" };

/** The follow-up app: one column made for a hand, on any screen. */
export default async function FollowLayout({ children }: { children: ReactNode }) {
  const me = await requireActor();
  return (
    <div className="fa">
      <header className="fa-top">
        <Link className="fa-brand" href="/app">
          <Mark size={34} />
          <span>
            مسار
            <small>{dayLong(new Date())}</small>
          </span>
        </Link>
        {me.demo ? (
          <p className="chip">
            <i className="chip-dot" aria-hidden="true" />
            بيانات تجريبية
          </p>
        ) : (
          <Link className="fa-full" href="/?full=1">
            مسار كاملاً
          </Link>
        )}
      </header>
      <main>{children}</main>
    </div>
  );
}

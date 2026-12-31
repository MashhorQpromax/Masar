import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { dayLong, initial } from "@/copy/format";
import { mayEnter } from "@/domain/auth";
import { requireInApp } from "@/server/auth/actor";
import { Mark } from "@/ui/icons";
import "./follow.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "المتابعة · مسار" };

/**
 * The follow-up app: one column made for a hand, on any screen. A person kept to this app finds
 * their own account here; everyone else also finds the way to the whole of Masar.
 */
export default async function FollowLayout({ children }: { children: ReactNode }) {
  const me = await requireInApp();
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
          <div className="fa-top-side">
            {mayEnter(me.role, "office") && (
              <Link className="fa-full" href="/?full=1">
                مسار كاملاً
              </Link>
            )}
            <Link className="fa-me-door" href="/app/me" aria-label={`حسابي · ${me.name}`}>
              {initial(me.name)}
            </Link>
          </div>
        )}
      </header>
      <main>{children}</main>
    </div>
  );
}

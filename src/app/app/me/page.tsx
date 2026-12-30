import type { Metadata } from "next";
import Link from "next/link";
import { Account } from "@/app/(app)/account/Account";
import { accountView } from "@/app/(app)/account/view";
import { signOut } from "@/app/login/actions";
import { requireInApp } from "@/server/auth/actor";
import { BackIcon, LeaveIcon } from "@/ui/icons";

export const metadata: Metadata = { title: "حسابي · مسار" };

/**
 * A person's own account, reached from the follow-up app: how they sign in, where they are signed
 * in, and the way out. It is the same account the office shows, on a page a person kept to the app
 * can open.
 */
export default async function MyAccountPage() {
  const me = await requireInApp();
  const view = await accountView(me);
  return (
    <>
      <div className="fa-head">
        <Link className="back" href="/app">
          <BackIcon />
          المتابعة
        </Link>
        <h1 className="fa-title">حسابي</h1>
        <p className="fa-lede">اختر كيف تدخل إلى مسار، وراجع أين أنت داخل.</p>
      </div>
      <div className="fa-me">
        <Account view={view} />
      </div>
      {!me.demo && (
        <form action={signOut} className="fa-foot">
          <button type="submit" className="btn btn--soft">
            <LeaveIcon size={16} />
            خروج
          </button>
        </form>
      )}
    </>
  );
}

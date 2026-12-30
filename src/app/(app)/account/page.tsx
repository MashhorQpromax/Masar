import type { Metadata } from "next";
import Link from "next/link";
import { requireActor } from "@/server/auth/actor";
import { BackIcon } from "@/ui/icons";
import { Account } from "./Account";
import { accountView } from "./view";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "حسابي · مسار" };

/** The person's own account: who they are here, how they sign in, and where they are signed in. */
export default async function AccountPage() {
  const me = await requireActor();
  const view = await accountView(me);

  return (
    <>
      <header className="head">
        <div>
          <Link className="back" href="/">
            <BackIcon />
            الطريق
          </Link>
          <h1 className="title">حسابي</h1>
          <p className="lede">اختر كيف تدخل إلى مسار، وراجع أين أنت داخل.</p>
        </div>
      </header>
      <Account view={view} />
    </>
  );
}

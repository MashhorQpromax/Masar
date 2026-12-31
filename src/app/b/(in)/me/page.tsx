import type { Metadata } from "next";
import Link from "next/link";
import { phoneText, phoneTyped } from "@/copy/clients";
import { BROKER_HOME } from "@/domain/brokers";
import { brokerAccount } from "@/server/brokers/access";
import { requireBroker } from "@/server/brokers/gate";
import { getDb } from "@/server/db/client";
import { BackIcon, LeaveIcon } from "@/ui/icons";
import { leave } from "../actions";
import { PasswordForm } from "./PasswordForm";

export const metadata: Metadata = { title: "حسابي · مسار" };

/** A broker's own account: the mobile they sign in with, a new password when they want one, and the way out. */
export default async function BrokerAccountPage() {
  const broker = await requireBroker();
  const account = await brokerAccount(await getDb(), broker);
  const phone = account?.phone ?? "";
  return (
    <>
      <div className="fa-head">
        <Link className="back" href={BROKER_HOME}>
          <BackIcon />
          معاملاتي
        </Link>
        <h1 className="fa-title">حسابي</h1>
        <p className="fa-lede">
          {broker.name}. تدخل برقم جوالك <b className="num">{phoneText(phone)}</b> وكلمة مرورك.
        </p>
      </div>
      <PasswordForm phone={phoneTyped(phone)} />
      <form action={leave} className="fa-foot">
        <button type="submit" className="btn btn--soft">
          <LeaveIcon size={16} />
          خروج
        </button>
      </form>
    </>
  );
}

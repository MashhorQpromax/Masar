import type { Metadata } from "next";
import Link from "next/link";
import { phoneText, phoneTyped } from "@/copy/clients";
import { BROKER_LOGIN } from "@/domain/brokers";
import { readInvite } from "@/server/brokers/access";
import { getDb } from "@/server/db/client";
import { StartForm } from "./StartForm";

/** The address is the invitation itself, so it is handed to no other site. */
export const metadata: Metadata = { title: "اختر كلمة مرورك · مسار", referrer: "no-referrer" };

/**
 * Where an invitation leads: its broker chooses their password, once, and is signed in. Opening the
 * page uses nothing up, so a preview of the address in a messaging app leaves the invitation as it
 * was. An invitation that was used, ran out, was replaced, or belongs to a stopped broker finds one
 * sentence here and nothing of anyone's.
 */
export default async function BrokerStartPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invited = await readInvite(await getDb(), { token });
  if (!invited) {
    return (
      <div className="fa-head fb-door-head">
        <h1 className="fa-title">هذه الدعوة لم تعد تعمل</h1>
        <p className="fa-lede">الدعوة تعمل مرة واحدة خلال أسبوع. إن اخترت كلمة مرورك من قبل فادخل بها، وإلا فاطلب دعوة جديدة من المكتب.</p>
        <Link className="btn btn--navy fb-door-go" href={BROKER_LOGIN}>
          صفحة الدخول
        </Link>
      </div>
    );
  }
  return (
    <>
      <div className="fa-head fb-door-head">
        <p className="fa-kicker">أهلاً {invited.name}</p>
        <h1 className="fa-title">اختر كلمة مرورك</h1>
        <p className="fa-lede">
          تدخل بها وبرقم جوالك <b className="num">{phoneText(invited.phone)}</b> إلى معاملاتك في كل مرة.
        </p>
      </div>
      <StartForm token={token} phone={phoneTyped(invited.phone)} />
    </>
  );
}

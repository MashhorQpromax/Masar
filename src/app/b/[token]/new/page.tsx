import Link from "next/link";
import { brokerPath } from "@/domain/brokers";
import { brokerOf } from "@/server/brokers/gate";
import { BackIcon } from "@/ui/icons";
import { NewForm } from "./NewForm";

/** A request the broker sends in: who it is for and what they ask. Papers follow it on its own page. */
export default async function BrokerNewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!(await brokerOf(token))) return null;
  return (
    <>
      <div className="fa-head">
        <Link className="back" href={brokerPath(token)}>
          <BackIcon />
          معاملاتي
        </Link>
        <h1 className="fa-title">معاملة جديدة</h1>
        <p className="fa-lede">اكتب ما تعرفه الآن. المستندات ترفقها بعد الإرسال.</p>
      </div>
      <NewForm token={token} />
    </>
  );
}

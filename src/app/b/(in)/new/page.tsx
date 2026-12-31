import Link from "next/link";
import { BROKER_HOME } from "@/domain/brokers";
import { requireBroker } from "@/server/brokers/gate";
import { BackIcon } from "@/ui/icons";
import { NewForm } from "./NewForm";

/** A request the broker sends in: who it is for and what they ask. Papers follow it on its own page. */
export default async function BrokerNewPage() {
  await requireBroker();
  return (
    <>
      <div className="fa-head">
        <Link className="back" href={BROKER_HOME}>
          <BackIcon />
          معاملاتي
        </Link>
        <h1 className="fa-title">معاملة جديدة</h1>
        <p className="fa-lede">اكتب ما تعرفه الآن. المستندات ترفقها بعد الإرسال.</p>
      </div>
      <NewForm />
    </>
  );
}

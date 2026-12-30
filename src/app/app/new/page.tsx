import Link from "next/link";
import { dayChoices } from "@/copy/follow";
import { requireActor } from "@/server/auth/actor";
import { todayIn } from "@/server/follow/service";
import { BackIcon } from "@/ui/icons";
import { NewForm } from "./NewForm";

export default async function NewRequestPage() {
  await requireActor("client.create");
  const today = todayIn(new Date());
  return (
    <>
      <div className="fa-head">
        <Link className="back" href="/app">
          <BackIcon />
          المتابعة
        </Link>
        <h1 className="fa-title">معاملة جديدة</h1>
        <p className="fa-lede">الاسم يكفي. الباقي متى عرفته.</p>
      </div>
      <NewForm today={today} days={dayChoices(today, { withToday: true })} />
    </>
  );
}

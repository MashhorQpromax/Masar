import Link from "next/link";
import { dayChoices, FOLLOW_OF } from "@/copy/follow";
import { can } from "@/domain/auth";
import { requireInApp } from "@/server/auth/actor";
import { brokerChoices } from "@/server/brokers/service";
import { getDb } from "@/server/db/client";
import { teamOf, todayIn } from "@/server/follow/service";
import { BackIcon } from "@/ui/icons";
import { NewForm } from "./NewForm";

export default async function NewRequestPage() {
  const me = await requireInApp("follow.work");
  const today = todayIn(new Date());
  const db = await getDb();
  const brokers = await brokerChoices(db);
  const team = await teamOf(db);
  // Who a new request is given to is the manager's to say, and only where there is more than one person to give it to.
  const hands =
    can(me.role, "follow.assign") && team.length > 1
      ? [
          // The first is what the form starts on: the person writing, or nobody where there is no such person.
          me.userId != null ? { value: "", label: "أنا" } : { value: "none", label: FOLLOW_OF.none },
          ...team.filter((person) => person.id !== me.userId).map((person) => ({ value: String(person.id), label: person.name })),
          ...(me.userId != null ? [{ value: "none", label: FOLLOW_OF.none }] : []),
        ]
      : [];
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
      <NewForm today={today} days={dayChoices(today, { withToday: true })} brokers={brokers} hands={hands} />
    </>
  );
}

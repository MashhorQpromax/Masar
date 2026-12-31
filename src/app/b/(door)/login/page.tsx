import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BROKER_HOME } from "@/domain/brokers";
import { currentBroker } from "@/server/brokers/gate";
import { dataMode } from "@/server/db/client";
import { DoorRoad } from "../../art";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "دخول الوسطاء · مسار" };

/**
 * The brokers' sign-in: a mobile and a password. A broker who is already signed in goes straight to
 * their requests. Nothing of anyone's is read here, and the page says the same to every visitor.
 */
export default async function BrokerLoginPage() {
  const demo = dataMode() === "demo";
  if (!demo && (await currentBroker())) redirect(BROKER_HOME);
  return (
    <>
      <div className="fa-head fb-door-head">
        <DoorRoad />
        <h1 className="fa-title">أهلاً بك</h1>
        <p className="fa-lede">ادخل برقم جوالك وكلمة مرورك لتتابع معاملاتك.</p>
      </div>
      <LoginForm demo={demo} />
      <p className="fb-door-note">لا حساب لك، أو نسيت كلمة مرورك؟ اطلب دعوة من المكتب.</p>
    </>
  );
}

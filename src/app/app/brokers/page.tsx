import type { Metadata } from "next";
import Link from "next/link";
import { brokerAccessSay, brokerInvite, brokerLoad, brokerSeen, brokersText, brokerWaits, looseText } from "@/copy/brokers";
import { phoneText, phoneTyped } from "@/copy/clients";
import { initial } from "@/copy/format";
import { BROKER_HOME, invitePath } from "@/domain/brokers";
import { requireInApp } from "@/server/auth/actor";
import { listBrokers } from "@/server/brokers/service";
import { getDb } from "@/server/db/client";
import { linkSecret, siteOrigin } from "@/server/messages/request";
import { BackIcon, PlusIcon } from "@/ui/icons";
import { Saved } from "../Saved";
import { AddBroker } from "./AddBroker";
import { BrokerTools } from "./BrokerTools";

export const metadata: Metadata = { title: "الوسطاء · مسار" };

const SAVED: Record<string, string> = { added: "أُضيف الوسيط" };
const one = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value)?.trim() ?? "";

/**
 * The brokers of the office: who brings requests from outside it, where each one stands with their
 * account, and what each one has open. A broker signs in with their mobile and a password nobody
 * here knows: the office sends them an invitation, and they choose it themselves. The office stops
 * an account when a broker leaves, and sends a new invitation when a password is lost.
 */
export default async function BrokersPage({ searchParams }: { searchParams: Promise<{ open?: string | string[]; add?: string | string[]; saved?: string | string[] }> }) {
  await requireInApp("broker.manage");
  const asked = await searchParams;
  const now = new Date();
  const brokers = await listBrokers(await getDb(), { secret: linkSecret(), now });
  const origin = (await siteOrigin()) ?? "";
  const opened = Number(one(asked.open));
  const adding = one(asked.add) === "1" || brokers.length === 0;
  const saved = SAVED[one(asked.saved)];

  return (
    <>
      {saved && <Saved text={saved} />}
      <div className="fa-head">
        <Link className="back" href="/app">
          <BackIcon />
          المتابعة
        </Link>
        <h1 className="fa-title">الوسطاء</h1>
        <p className="fa-lede">{brokers.length ? brokersText(brokers.length, brokers.filter((broker) => !broker.active).length) : "لكل وسيط حساب يدخله برقم جواله وكلمة مرور يختارها بنفسه، يرفع منه معاملاته ويتابعها."}</p>
      </div>

      {adding && <AddBroker first={brokers.length === 0} />}

      <ul className="fa-list">
        {brokers.map((broker, index) => {
          const url = broker.invite ? `${origin}${invitePath(broker.invite.token)}` : null;
          return (
            <li key={broker.id} className="fb-broker" data-off={!broker.active || undefined} style={{ animationDelay: `${Math.min(index, 10) * 0.05}s` }}>
              <details open={opened === broker.id || undefined}>
                <summary>
                  <span className="avatar" aria-hidden="true">
                    {initial(broker.name)}
                  </span>
                  <span className="fa-card-text">
                    <span className="fa-card-top">
                      <b>{broker.name}</b>
                      {!broker.active ? (
                        <span className="fa-due">موقوف</span>
                      ) : broker.waiting > 0 ? (
                        <span className="fa-due" data-group="today">
                          {brokerWaits(broker.waiting)}
                        </span>
                      ) : null}
                    </span>
                    <small>
                      {brokerLoad(broker.open, broker.total)} · {brokerSeen(broker.access, broker.lastSeenAt, now)}
                    </small>
                  </span>
                </summary>
                <div className="fb-broker-body">
                  {broker.loose.length > 0 && <p className="fb-loose">{looseText(broker.loose.map((file) => file.name))}</p>}
                  <BrokerTools
                    broker={{ id: broker.id, name: broker.name, phone: broker.phone, phoneShown: phoneText(broker.phone), phoneTyped: phoneTyped(broker.phone), access: broker.access, loose: broker.loose.length }}
                    say={brokerAccessSay(broker.access, broker.invite?.expiresAt ?? null)}
                    invite={url ? brokerInvite(broker.name, url, `${origin}${BROKER_HOME}`) : null}
                  />
                </div>
              </details>
            </li>
          );
        })}
      </ul>

      {!adding && (
        <Link className="fa-add" href="/app/brokers?add=1">
          <PlusIcon size={22} />
          وسيط جديد
        </Link>
      )}
    </>
  );
}

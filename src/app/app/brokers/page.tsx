import type { Metadata } from "next";
import Link from "next/link";
import { brokerInvite, brokerLoad, brokerSeen, brokersText, brokerWaits, looseText } from "@/copy/brokers";
import { phoneText } from "@/copy/clients";
import { initial } from "@/copy/format";
import { brokerPath } from "@/domain/brokers";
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
 * The brokers of the office: who brings requests from outside it, the link each one enters by, and
 * what each one has open. A broker has no account: the link is their key, so it is sent to them and
 * to nobody else, stopped when they leave, and replaced when it may have reached other hands.
 */
export default async function BrokersPage({ searchParams }: { searchParams: Promise<{ open?: string | string[]; add?: string | string[]; saved?: string | string[] }> }) {
  await requireInApp("broker.manage");
  const asked = await searchParams;
  const now = new Date();
  const brokers = await listBrokers(await getDb(), { secret: linkSecret() });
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
        <p className="fa-lede">{brokers.length ? brokersText(brokers.length, brokers.filter((broker) => !broker.active).length) : "لكل وسيط رابط خاص يرفع منه معاملاته ويتابعها، بلا حساب ولا كلمة مرور."}</p>
      </div>

      {adding && <AddBroker first={brokers.length === 0} />}

      <ul className="fa-list">
        {brokers.map((broker, index) => {
          const url = broker.token ? `${origin}${brokerPath(broker.token)}` : null;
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
                      {brokerLoad(broker.open, broker.total)} · {brokerSeen(broker.lastViewAt, now)}
                    </small>
                  </span>
                </summary>
                <div className="fb-broker-body">
                  {broker.loose.length > 0 && <p className="fb-loose">{looseText(broker.loose.map((file) => file.name))}</p>}
                  <BrokerTools
                    broker={{ id: broker.id, name: broker.name, phone: broker.phone, phoneShown: broker.phone ? phoneText(broker.phone) : "", active: broker.active, loose: broker.loose.length }}
                    url={url}
                    invite={url ? brokerInvite(broker.name, url) : null}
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

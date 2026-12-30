import Link from "next/link";
import { brokerHeadline, brokerLede } from "@/copy/brokers";
import { brokerPath, brokersMove, standingEnded } from "@/domain/brokers";
import { brokerRequests, openBroker } from "@/server/brokers/portal";
import { getDb } from "@/server/db/client";
import { PlusIcon } from "@/ui/icons";
import { PaperRoad } from "./art";
import { BrokerCard } from "./parts";

/** A broker's requests: what waits on them first, what is moving next, and what ended last. */
export default async function BrokerHome({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const db = await getDb();
  // Nobody is signed in: the link is looked up here, and everything below is read for the broker it opens.
  const broker = await openBroker(db, { token, count: true });
  if (!broker) return null;
  const rows = await brokerRequests(db, broker);
  const open = rows.filter((row) => !standingEnded(row.standing));
  const ended = rows.filter((row) => standingEnded(row.standing));
  const home = brokerPath(token);

  return (
    <>
      <div className="fa-head">
        <p className="fa-kicker">أهلاً {broker.name}</p>
        <h1 className="fa-title">{brokerHeadline(open.length, rows.length)}</h1>
        {open.length > 0 && <p className="fa-lede">{brokerLede(open.filter((row) => brokersMove(row.standing)).length, open.length)}</p>}
      </div>

      {rows.length === 0 && (
        <div className="fa-empty">
          <PaperRoad />
          <p>ارفع معاملتك من هنا، وتابعها خطوة بخطوة حتى تنتهي.</p>
        </div>
      )}

      {open.length > 0 && (
        <ul className="fa-list">
          {open.map((row, index) => (
            <BrokerCard key={row.id} row={row} href={`${home}/r/${row.id}`} index={index} />
          ))}
        </ul>
      )}

      {ended.length > 0 && (
        <section className="fa-group">
          <h2 className="fa-group-title">
            المنتهية
            <span className="num">{ended.length}</span>
          </h2>
          <ul className="fa-list">
            {ended.map((row, index) => (
              <BrokerCard key={row.id} row={row} href={`${home}/r/${row.id}`} index={index} />
            ))}
          </ul>
        </section>
      )}

      <Link className="fa-add" href={`${home}/new`}>
        <PlusIcon size={22} />
        ارفع معاملة
      </Link>
    </>
  );
}

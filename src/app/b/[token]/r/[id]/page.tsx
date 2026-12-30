import Link from "next/link";
import { notFound } from "next/navigation";
import { BROKER_FILE_SAID, BROKER_SAVED, BROKER_STANDING, BROKER_STANDING_SAY } from "@/copy/brokers";
import { agoText } from "@/copy/messages";
import { brokerPath, brokersMove, standingEnded } from "@/domain/brokers";
import { rowId } from "@/domain/shared/ids";
import { brokerOf } from "@/server/brokers/gate";
import { brokerRequest } from "@/server/brokers/portal";
import { getDb } from "@/server/db/client";
import { BackIcon } from "@/ui/icons";
import { Saved } from "@/app/app/Saved";
import { askOf, toneOf } from "../../parts";
import { Compose } from "./Compose";

const one = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value)?.trim() ?? "";

/**
 * One request as its broker sees it: where it stands, and the talk with the office about it. What the
 * office writes for itself, the client's number and the file's papers are not on this page. A request
 * that ended can still be written on: it is how its broker asks the office to look at it again.
 */
export default async function BrokerRequestPage({ params, searchParams }: { params: Promise<{ token: string; id: string }>; searchParams: Promise<{ saved?: string | string[] }> }) {
  const { token, id } = await params;
  const broker = await brokerOf(token);
  if (!broker) return null;
  const clientId = rowId(id);
  if (clientId == null) notFound();
  const card = await brokerRequest(await getDb(), broker, clientId);
  if (!card) notFound();
  const now = new Date();
  const saved = BROKER_SAVED[one((await searchParams).saved)];
  const ended = standingEnded(card.standing);

  return (
    <>
      {saved && <Saved text={saved} />}
      <div className="fa-head">
        <Link className="back" href={brokerPath(token)}>
          <BackIcon />
          معاملاتي
        </Link>
        <h1 className="fa-title fa-title--name">{card.name}</h1>
        {askOf(card) && <p className="fa-lede">{askOf(card)}</p>}
      </div>

      <section className="fb-state" data-move={brokersMove(card.standing) || undefined} aria-label="حالة المعاملة">
        <span className="fa-due" data-group={toneOf(card.standing)}>
          {BROKER_STANDING[card.standing]}
        </span>
        <p>{BROKER_STANDING_SAY[card.standing]}</p>
      </section>

      <section className="fb-talk" aria-label="المراسلة مع المكتب">
        {card.thread.length === 0 && <p className="fa-none">لم يُكتب شيء بعد. اكتب للمكتب من الأسفل.</p>}
        <ol className="fb-thread">
          {card.thread.map((said) => (
            <li key={said.id} data-mine={said.mine || undefined} data-file={said.file || undefined}>
              <p>{said.file ? BROKER_FILE_SAID.mine(said.body) : said.body}</p>
              <small>
                {said.mine ? "أنت" : "المكتب"} · {agoText(said.at, now)}
              </small>
            </li>
          ))}
        </ol>
      </section>

      <Compose token={token} clientId={card.id} ended={ended} />
    </>
  );
}

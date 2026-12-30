import Link from "next/link";
import { notFound } from "next/navigation";
import { BROKER_FILE_SAID } from "@/copy/brokers";
import { NOTE_KIND, phoneText } from "@/copy/clients";
import { dayChoices, dueText, FOLLOW_OF, FOLLOW_STATE, SAVED, withText } from "@/copy/follow";
import { agoText } from "@/copy/messages";
import { can, mayEnter } from "@/domain/auth";
import { isBrokerLine } from "@/domain/brokers";
import { groupOf, isFollowOpen } from "@/domain/follow";
import { rowId } from "@/domain/shared/ids";
import { followScope, requireInApp } from "@/server/auth/actor";
import { brokerChoices } from "@/server/brokers/service";
import { getDb } from "@/server/db/client";
import { getFollow, teamOf, todayIn } from "@/server/follow/service";
import { BackIcon } from "@/ui/icons";
import { assign, reopen, tieBroker } from "../actions";
import { ChatIcon, PhoneIcon } from "../art";
import { askOf, telOf, waOf } from "../parts";
import { Saved } from "../Saved";
import { Attach } from "./Attach";
import { BrokerWord } from "./BrokerWord";
import { CloseForm } from "./CloseForm";
import { FollowForm } from "./FollowForm";
import { Pick } from "./Pick";
import { Take } from "./Take";

export default async function RequestPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string | string[] }> }) {
  const me = await requireInApp();
  // Working a request is one right: writing on it, seeing the number to call, and opening its files.
  const mayWork = can(me.role, "follow.work");
  const mayAssign = can(me.role, "follow.assign");
  const mayTie = can(me.role, "broker.manage");
  const clientId = rowId((await params).id);
  if (clientId == null) notFound();
  const now = new Date();
  const today = todayIn(now);
  const db = await getDb();
  // A request out of a person's sight is answered as one that does not exist.
  const card = await getFollow(db, clientId, followScope(me));
  if (!card) notFound();
  const team = await teamOf(db);
  const shared = team.length > 1;
  const brokers = mayTie ? await brokerChoices(db) : [];
  const ended = card.state === "won" || card.state === "lost";
  const group = ended || card.fresh ? null : groupOf(card.due, today);
  const facts = [askOf(card), card.city, card.source && `عن طريق ${card.source}`].filter(Boolean);
  // The person a request is with may no longer work requests: they stay named until it is given to another.
  const hands = [{ value: "none", label: FOLLOW_OF.none }, ...team.map((person) => ({ value: String(person.id), label: person.name }))];
  if (card.ownerId != null && !team.some((person) => person.id === card.ownerId)) hands.push({ value: String(card.ownerId), label: card.owner ?? "" });
  const through = [{ value: "none", label: "بلا وسيط" }, ...brokers.map((broker) => ({ value: String(broker.id), label: broker.name }))];
  if (card.broker && !brokers.some((broker) => broker.id === card.broker!.id)) through.push({ value: String(card.broker.id), label: card.broker.name });
  const pickOwner = mayAssign && shared;
  // Who a request is with is said to someone it is not with: nobody needs telling about their own.
  const elsewhere = shared && !ended && card.ownerId !== me.userId;
  const pickBroker = mayTie && (brokers.length > 0 || card.broker != null);
  // The broker of a closed request can still be written to, while their link opens.
  const word = ended && mayWork && card.broker?.active ? { name: card.broker.name, waits: card.brokerSpoke } : null;

  // Taking a request is the one thing saved here that leaves the person on this page.
  const saved = [(await searchParams).saved].flat()[0] === "taken" ? SAVED.taken : undefined;

  return (
    <>
      {saved && <Saved text={saved} />}
      <div className="fa-head">
        <Link className="back" href="/app">
          <BackIcon />
          المتابعة
        </Link>
        <h1 className="fa-title fa-title--name">{card.name}</h1>
        {facts.length > 0 && <p className="fa-lede">{facts.join(" · ")}</p>}
        <p className="fa-where">
          <span className="fa-due" data-group={group ?? card.state}>
            {card.fresh ? "لم تُتابع بعد" : FOLLOW_STATE[card.state]}
          </span>
          {!ended && !card.fresh && (
            <span>
              {card.nextStep ? `${card.nextStep} · ` : ""}
              {dueText(card.due, today)}
            </span>
          )}
        </p>
      </div>

      {(pickOwner || pickBroker || elsewhere) && (
        <div className="fa-hands">
          {pickOwner ? (
            <Pick key={`owner-${card.ownerId ?? "none"}`} label="المسؤول" value={card.ownerId == null ? "none" : String(card.ownerId)} options={hands} send={assign.bind(null, card.id)} />
          ) : (
            elsewhere && (
              <div className="fa-hand">
                <span>{withText(card.owner)}</span>
                {card.ownerId == null && mayWork && me.userId != null && <Take clientId={card.id} />}
              </div>
            )
          )}
          {pickBroker && <Pick key={`broker-${card.broker?.id ?? "none"}`} label="الوسيط" value={card.broker ? String(card.broker.id) : "none"} options={through} send={tieBroker.bind(null, card.id)} />}
          {card.broker && !card.broker.active && mayTie && <p className="fa-none">رابط هذا الوسيط موقوف، فلا يقرأ ما يُكتب له.</p>}
        </div>
      )}

      {mayWork && card.phone && (
        <div className="fa-reach">
          <a className="fa-reach-do" href={telOf(card.phone)}>
            <PhoneIcon />
            اتصل
            <small className="num">{phoneText(card.phone)}</small>
          </a>
          <a className="fa-reach-do" href={waOf(card.phone)} target="_blank" rel="noreferrer">
            <ChatIcon />
            واتساب
          </a>
        </div>
      )}

      {mayWork && !ended && (
        <FollowForm
          clientId={card.id}
          state={isFollowOpen(card.state) && !card.fresh ? card.state : "new"}
          today={today}
          days={dayChoices(today)}
          broker={card.broker?.active ? { name: card.broker.name, waits: card.brokerSpoke } : null}
        />
      )}

      {/* A closed request is opened again, or its broker is answered while it stays closed. An answer the broker waits for comes first. */}
      {word && card.brokerSpoke && <BrokerWord key={`word-${card.lines[0]?.id ?? 0}`} clientId={card.id} broker={word} />}
      {ended && mayWork && (
        <form action={reopen.bind(null, card.id)} className="fa-reopen">
          <button type="submit" className="btn btn--navy">
            أعد فتحها
          </button>
        </form>
      )}
      {word && !card.brokerSpoke && <BrokerWord key={`word-${card.lines[0]?.id ?? 0}`} clientId={card.id} broker={word} />}

      {mayWork && (
        <section className="fa-log">
          <h2 className="fa-group-title">
            الملفات
            {card.files.length > 0 && <span className="num">{card.files.length}</span>}
          </h2>
          <div className="fa-files">
            {card.files.map((file) => (
              <span key={file.id} className="file">
                <a href={`/app/files/${file.id}`} target="_blank" rel="noreferrer">
                  <bdi>{file.name}</bdi>
                </a>
              </span>
            ))}
            <Attach clientId={card.id} more={card.files.length > 0} />
          </div>
        </section>
      )}

      <section className="fa-log">
        <h2 className="fa-group-title">ما جرى</h2>
        {card.lines.length ? (
          <ol className="fa-lines">
            {card.lines.map((line) => (
              <li key={line.id} data-kind={line.kind} data-talk={isBrokerLine(line.kind) || undefined}>
                <p>{line.kind === "broker_file" ? BROKER_FILE_SAID.theirs(line.body) : line.body}</p>
                <small>{[NOTE_KIND[line.kind] ?? NOTE_KIND.note, line.by, agoText(line.at, now)].filter(Boolean).join(" · ")}</small>
              </li>
            ))}
          </ol>
        ) : (
          <p className="fa-none">لم يُكتب شيء بعد.</p>
        )}
      </section>

      <div className="fa-foot">
        {mayEnter(me.role, "office") && <Link href={card.dealId ? `/deals/${card.dealId}` : `/clients/${card.id}`}>{card.dealId ? "افتح الصفقة" : "افتح الملف كاملاً"}</Link>}
        {mayWork && !ended && !card.dealId && !card.fresh && <CloseForm clientId={card.id} broker={card.broker?.active ? card.broker.name : null} />}
      </div>
    </>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { NOTE_KIND, phoneText } from "@/copy/clients";
import { dayChoices, dueText, FOLLOW_STATE } from "@/copy/follow";
import { agoText } from "@/copy/messages";
import { can } from "@/domain/auth";
import { groupOf, isFollowOpen } from "@/domain/follow";
import { requireActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { getFollow, todayIn } from "@/server/follow/service";
import { BackIcon } from "@/ui/icons";
import { reopen } from "../actions";
import { ChatIcon, PhoneIcon } from "../art";
import { askOf, telOf, waOf } from "../parts";
import { CloseForm } from "./CloseForm";
import { FollowForm } from "./FollowForm";

export default async function RequestPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireActor();
  const maySee = can(me.role, "client.view_pii");
  const mayWrite = can(me.role, "client.edit");
  const clientId = Number((await params).id);
  if (!Number.isInteger(clientId) || clientId <= 0) notFound();
  const now = new Date();
  const today = todayIn(now);
  const card = await getFollow(await getDb(), clientId);
  if (!card) notFound();
  const ended = card.state === "won" || card.state === "lost";
  const group = ended || card.fresh ? null : groupOf(card.due, today);
  const facts = [askOf(card), card.city, card.source && `عن طريق ${card.source}`].filter(Boolean);

  return (
    <>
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

      {maySee && card.phone && (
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

      {mayWrite && !ended && <FollowForm clientId={card.id} state={isFollowOpen(card.state) && !card.fresh ? card.state : "new"} today={today} days={dayChoices(today)} />}

      {ended && mayWrite && (
        <form action={reopen.bind(null, card.id)} className="fa-reopen">
          <button type="submit" className="btn btn--navy">
            أعد فتحها
          </button>
        </form>
      )}

      <section className="fa-log">
        <h2 className="fa-group-title">ما جرى</h2>
        {card.lines.length ? (
          <ol className="fa-lines">
            {card.lines.map((line) => (
              <li key={line.id} data-kind={line.kind}>
                <p>{line.body}</p>
                <small>{[NOTE_KIND[line.kind] ?? NOTE_KIND.note, line.by, agoText(line.at, now)].filter(Boolean).join(" · ")}</small>
              </li>
            ))}
          </ol>
        ) : (
          <p className="fa-none">لم يُكتب شيء بعد.</p>
        )}
      </section>

      <div className="fa-foot">
        <Link href={card.dealId ? `/deals/${card.dealId}` : `/clients/${card.id}`}>{card.dealId ? "افتح الصفقة" : "افتح الملف كاملاً"}</Link>
        {mayWrite && !ended && !card.dealId && !card.fresh && <CloseForm clientId={card.id} />}
      </div>
    </>
  );
}

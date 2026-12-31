import Link from "next/link";
import { foundText } from "@/copy/clients";
import { dayHeadline, dueText, FOLLOW_GROUP, FOLLOW_OF, openCount, requestsCount, SAVED } from "@/copy/follow";
import { ltr } from "@/copy/format";
import { firstName } from "@/copy/messages";
import { can, ownRequestsOnly } from "@/domain/auth";
import { findRequests, groupOf, type FollowGroup } from "@/domain/follow";
import { followScope, requireInApp } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { endedCount, listAskedAgain, listFollow, teamOf, todayIn, type FollowRow } from "@/server/follow/service";
import { BackIcon, PlusIcon, SearchIcon } from "@/ui/icons";
import { ChatIcon, ClearRoad, PhoneIcon } from "./art";
import { askOf, RequestCard, telOf, waOf } from "./parts";
import { Saved } from "./Saved";

const ORDER: FollowGroup[] = ["late", "today", "ahead", "undated"];
/** A list this long is easier to search than to scroll. */
const SEARCH_FROM = 6;

const one = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value)?.trim() ?? "";

/** Whose requests the list shows: everyone's, the person's own, the ones nobody took, or one colleague's. */
type Of = "all" | "mine" | "none" | number;

export default async function FollowHome({ searchParams }: { searchParams: Promise<{ saved?: string | string[]; show?: string | string[]; q?: string | string[]; of?: string | string[] }> }) {
  const me = await requireInApp();
  // Working a request is one right: writing on it, adding one, and seeing the number to call.
  const mayWork = can(me.role, "follow.work");
  const seen = followScope(me);
  const asked = await searchParams;
  const saved = SAVED[one(asked.saved)];
  const q = one(asked.q).slice(0, 60);
  const db = await getDb();
  const today = todayIn(new Date());

  if (one(asked.show) === "ended") {
    const rows = await listFollow(db, { ended: true, seen });
    return (
      <>
        <div className="fa-head">
          <Link className="back" href="/app">
            <BackIcon />
            المتابعة
          </Link>
          <h1 className="fa-title">المقفلة</h1>
          <p className="fa-lede">{rows.length ? "آخر ما أُقفل أولاً." : "لا معاملات مقفلة."}</p>
        </div>
        <ul className="fa-list">
          {rows.map((row, index) => (
            <RequestCard key={row.id} row={row} today={today} index={index} callable={false} />
          ))}
        </ul>
      </>
    );
  }

  const open = await listFollow(db, { seen });
  // A closed request its broker wrote on since is asked about again: it is read here, where the office looks.
  const again = await listAskedAgain(db, seen);
  const team = await teamOf(db);
  // Who a request is with is said only where more than one person works requests.
  const shared = team.length > 1;
  const others = ownRequestsOnly(me.role) ? [] : team.filter((person) => person.id !== me.userId);
  const picked = one(asked.of);
  const of: Of = !shared ? "all" : picked === "mine" && me.userId != null ? "mine" : picked === "none" ? "none" : (others.find((person) => String(person.id) === picked)?.id ?? "all");
  const inHands = (row: FollowRow, whose: Of): boolean => whose === "all" || (whose === "mine" ? row.ownerId === me.userId : whose === "none" ? row.ownerId == null : row.ownerId === whose);
  const count = (whose: Of): number => open.filter((row) => inHands(row, whose)).length;
  const shown = open.filter((row) => inHands(row, of));
  // A card names who a request is with where the list mixes hands, and only to someone it is not with.
  const named = (row: FollowRow): boolean => shared && of === "all" && row.ownerId !== me.userId;

  const rows = findRequests([...shown, ...again.filter((row) => inHands(row, of))], q, mayWork);
  const ended = await endedCount(db, seen);
  // What a broker wrote last waits for an answer, whatever its day: it is read first, in its own group.
  const spoke = rows.filter((row) => row.brokerSpoke);
  const groups = new Map<FollowGroup, FollowRow[]>();
  for (const row of rows.filter((row) => !row.brokerSpoke)) {
    const group = groupOf(row.due, today);
    groups.set(group, [...(groups.get(group) ?? []), row]);
  }
  const late = groups.get("late")?.length ?? 0;
  const due = late + (groups.get("today")?.length ?? 0);
  const waiting = due + spoke.length;
  // The one to start with is the one that waited longest. A search shows what it found and nothing else.
  const first = due && !q ? (groups.get("late") ?? groups.get("today"))?.[0] : undefined;
  const colleague = typeof of === "number" ? others.find((person) => person.id === of) : undefined;
  const link = (whose: string): string => (whose === "all" ? "/app" : `/app?of=${whose}`);

  return (
    <>
      {saved && <Saved text={saved} />}
      <div className="fa-head">
        {q ? (
          <>
            <h1 className="fa-title fa-title--name">{foundText(rows.length, q)}</h1>
            <p className="fa-lede">
              <Link className="lede-link" href={link(String(of))}>
                اعرض الكل
              </Link>
            </p>
          </>
        ) : (
          <>
            <p className="fa-kicker">{colleague ? `مع ${firstName(colleague.name)}` : of === "none" ? "تنتظر من يستلمها" : waiting ? "تنتظرك اليوم" : "المتابعة"}</p>
            <h1 className="fa-title">
              {colleague || of === "none" ? (shown.length ? requestsCount(shown.length) : "لا معاملات") : of === "mine" && !shown.length ? "لا معاملات معك" : dayHeadline(waiting, shown.length)}
            </h1>
            {shown.length > 0 && (
              <p className="fa-lede">
                {late > 0 && <b data-late>{ltr(late)} متأخرة</b>}
                {late > 0 && " · "}
                {openCount(shown.length)}
              </p>
            )}
          </>
        )}
      </div>

      {shared && !q && (
        <nav className="fa-of" aria-label="معاملات من">
          <Link href={link("all")} aria-current={of === "all" ? "true" : undefined}>
            {FOLLOW_OF.all} <span className="num">{ltr(open.length)}</span>
          </Link>
          {me.userId != null && (
            <Link href={link("mine")} aria-current={of === "mine" ? "true" : undefined}>
              {FOLLOW_OF.mine} <span className="num">{ltr(count("mine"))}</span>
            </Link>
          )}
          <Link href={link("none")} aria-current={of === "none" ? "true" : undefined}>
            {FOLLOW_OF.none} <span className="num">{ltr(count("none"))}</span>
          </Link>
          {others.map((person) => (
            <Link key={person.id} href={link(String(person.id))} aria-current={of === person.id ? "true" : undefined}>
              {firstName(person.name)} <span className="num">{ltr(count(person.id))}</span>
            </Link>
          ))}
        </nav>
      )}

      {first && (
        <section className="fa-next" aria-label="ابدأ بهذه">
          <p className="fa-next-label">ابدأ بهذه · {dueText(first.due, today)}</p>
          <h2 className="fa-next-title">{first.nextStep ?? "تابعها"}</h2>
          <p className="fa-next-who">
            {first.name}
            {askOf(first) && ` · ${askOf(first)}`}
          </p>
          <div className="fa-next-do">
            {mayWork && first.phone && (
              <>
                <a className="fa-round" href={telOf(first.phone)} aria-label={`اتصل بـ ${first.name}`}>
                  <PhoneIcon size={22} />
                </a>
                <a className="fa-round" href={waOf(first.phone)} target="_blank" rel="noreferrer" aria-label={`واتساب ${first.name}`}>
                  <ChatIcon size={22} />
                </a>
              </>
            )}
            <Link className="btn btn--coral" href={`/app/${first.id}`}>
              سجّل المتابعة
            </Link>
          </div>
        </section>
      )}

      {open.length === 0 && again.length === 0 && (
        <div className="fa-empty">
          <ClearRoad />
          <p>كل معاملة تصلك تُكتب هنا مرة واحدة، ثم تذكّرك بموعدها.</p>
        </div>
      )}
      {open.length > 0 && !waiting && !q && (
        <div className="fa-empty fa-empty--small">
          <ClearRoad />
        </div>
      )}

      {(shown.length >= SEARCH_FROM || q) && (
        <form className="fa-search" action="/app" role="search">
          <SearchIcon />
          <input name="q" defaultValue={q} placeholder={mayWork ? "ابحث باسم أو جوال" : "ابحث باسم"} aria-label="ابحث في المعاملات" autoComplete="off" enterKeyHint="search" maxLength={60} />
          {of !== "all" && <input type="hidden" name="of" value={String(of)} />}
        </form>
      )}

      {spoke.length > 0 && (
        <section className="fa-group">
          <h2 className="fa-group-title" data-group="spoke">
            كتب الوسيط
            <span className="num">{spoke.length}</span>
          </h2>
          <ul className="fa-list">
            {spoke.map((row, index) => (
              <RequestCard key={row.id} row={row} today={today} index={index} callable={mayWork} team={named(row)} spoke />
            ))}
          </ul>
        </section>
      )}

      {ORDER.filter((group) => groups.has(group)).map((group) => (
        <section key={group} className="fa-group">
          <h2 className="fa-group-title" data-group={group}>
            {FOLLOW_GROUP[group]}
            <span className="num">{groups.get(group)!.length}</span>
          </h2>
          <ul className="fa-list">
            {groups.get(group)!.map((row, index) => (
              <RequestCard key={row.id} row={row} today={today} index={index} callable={mayWork} team={named(row)} />
            ))}
          </ul>
        </section>
      ))}

      {!q && (ended > 0 || can(me.role, "broker.manage")) && (
        <nav className="fa-doors" aria-label="أبواب أخرى">
          {ended > 0 && (
            <Link href="/app?show=ended">
              المقفلة <span className="num">{ltr(ended)}</span>
            </Link>
          )}
          {can(me.role, "broker.manage") && <Link href="/app/brokers">الوسطاء</Link>}
        </nav>
      )}

      {mayWork && (
        <Link className="fa-add" href="/app/new">
          <PlusIcon size={22} />
          معاملة جديدة
        </Link>
      )}
    </>
  );
}

import Link from "next/link";
import { foundText } from "@/copy/clients";
import { dayHeadline, dueText, FOLLOW_GROUP, requestsCount, SAVED } from "@/copy/follow";
import { ltr } from "@/copy/format";
import { can } from "@/domain/auth";
import { findRequests, groupOf, type FollowGroup } from "@/domain/follow";
import { requireActor } from "@/server/auth/actor";
import { getDb } from "@/server/db/client";
import { endedCount, listFollow, todayIn } from "@/server/follow/service";
import { BackIcon, PlusIcon, SearchIcon } from "@/ui/icons";
import { ChatIcon, ClearRoad, PhoneIcon } from "./art";
import { askOf, RequestCard, telOf, waOf } from "./parts";
import { Saved } from "./Saved";

const ORDER: FollowGroup[] = ["late", "today", "ahead", "undated"];
/** A list this long is easier to search than to scroll. */
const SEARCH_FROM = 6;

const one = (value: string | string[] | undefined): string => (Array.isArray(value) ? value[0] : value)?.trim() ?? "";

export default async function FollowHome({ searchParams }: { searchParams: Promise<{ saved?: string | string[]; show?: string | string[]; q?: string | string[] }> }) {
  const me = await requireActor();
  const callable = can(me.role, "client.view_pii");
  const mayAdd = can(me.role, "client.create");
  const asked = await searchParams;
  const saved = SAVED[one(asked.saved)];
  const q = one(asked.q).slice(0, 60);
  const db = await getDb();
  const today = todayIn(new Date());

  if (one(asked.show) === "ended") {
    const rows = await listFollow(db, { ended: true });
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

  const open = await listFollow(db);
  const rows = findRequests(open, q, callable);
  const ended = await endedCount(db);
  const groups = new Map<FollowGroup, typeof rows>();
  for (const row of rows) {
    const group = groupOf(row.due, today);
    groups.set(group, [...(groups.get(group) ?? []), row]);
  }
  const late = groups.get("late")?.length ?? 0;
  const waiting = late + (groups.get("today")?.length ?? 0);
  // The one to start with is the one that waited longest. A search shows what it found and nothing else.
  const first = waiting && !q ? rows[0] : undefined;

  return (
    <>
      {saved && <Saved text={saved} />}
      <div className="fa-head">
        {q ? (
          <>
            <h1 className="fa-title fa-title--name">{foundText(rows.length, q)}</h1>
            <p className="fa-lede">
              <Link className="lede-link" href="/app">
                اعرض الكل
              </Link>
            </p>
          </>
        ) : (
          <>
            <p className="fa-kicker">{waiting ? "تنتظرك اليوم" : "المتابعة"}</p>
            <h1 className="fa-title">{dayHeadline(waiting, open.length)}</h1>
            {open.length > 0 && (
              <p className="fa-lede">
                {late > 0 && <b data-late>{ltr(late)} متأخرة</b>}
                {late > 0 && " · "}
                {requestsCount(open.length)} مفتوحة
              </p>
            )}
          </>
        )}
      </div>

      {first && (
        <section className="fa-next" aria-label="ابدأ بهذه">
          <p className="fa-next-label">ابدأ بهذه · {dueText(first.due, today)}</p>
          <h2 className="fa-next-title">{first.nextStep ?? "تابعها"}</h2>
          <p className="fa-next-who">
            {first.name}
            {askOf(first) && ` · ${askOf(first)}`}
          </p>
          <div className="fa-next-do">
            {callable && first.phone && (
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

      {open.length === 0 && (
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

      {(open.length >= SEARCH_FROM || q) && (
        <form className="fa-search" action="/app" role="search">
          <SearchIcon />
          <input name="q" defaultValue={q} placeholder={callable ? "ابحث باسم أو جوال" : "ابحث باسم"} aria-label="ابحث في المعاملات" autoComplete="off" enterKeyHint="search" maxLength={60} />
        </form>
      )}

      {ORDER.filter((group) => groups.has(group)).map((group) => (
        <section key={group} className="fa-group">
          <h2 className="fa-group-title" data-group={group}>
            {FOLLOW_GROUP[group]}
            <span className="num">{groups.get(group)!.length}</span>
          </h2>
          <ul className="fa-list">
            {groups.get(group)!.map((row, index) => (
              <RequestCard key={row.id} row={row} today={today} index={index} callable={callable} />
            ))}
          </ul>
        </section>
      ))}

      {ended > 0 && !q && (
        <Link className="fa-ended" href="/app?show=ended">
          المقفلة <span className="num">{ended}</span>
        </Link>
      )}

      {mayAdd && (
        <Link className="fa-add" href="/app/new">
          <PlusIcon size={22} />
          معاملة جديدة
        </Link>
      )}
    </>
  );
}

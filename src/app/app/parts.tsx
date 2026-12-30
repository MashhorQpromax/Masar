import Link from "next/link";
import { amountParts, initial } from "@/copy/format";
import { dueText, FOLLOW_KIND, FOLLOW_STATE } from "@/copy/follow";
import { groupOf } from "@/domain/follow";
import type { FollowRow } from "@/server/follow/service";
import { PhoneIcon } from "./art";

/** "رهن عقاري · 800,000 ريال" */
export function askOf(row: Pick<FollowRow, "kind" | "amount">): string {
  const amount = row.amount ? amountParts(row.amount) : null;
  return [row.kind && FOLLOW_KIND[row.kind], amount && `${amount.figure} ${amount.unit}`].filter(Boolean).join(" · ");
}

export const telOf = (phone: string): string => `tel:+${phone}`;
export const waOf = (phone: string): string => `https://wa.me/${phone}`;

/** The colour a request's first letter takes: coral when it is late, the sun when it is for today. */
const TONE = { late: "bad", today: "hot" } as const;

/** One request in a list: who and when on one line, then what they ask for and what comes next. The call button is beside it, not inside it. */
export function RequestCard({ row, today, index, callable }: { row: FollowRow; today: string; index: number; callable: boolean }) {
  const ended = row.state === "won" || row.state === "lost";
  const group = ended ? null : groupOf(row.due, today);
  const tone = group === "late" || group === "today" ? TONE[group] : undefined;
  return (
    <li className="fa-card" data-group={group ?? row.state} style={{ animationDelay: `${Math.min(index, 10) * 0.05}s` }}>
      <Link className="fa-card-main" href={`/app/${row.id}`} data-tone={tone}>
        <span className="avatar" aria-hidden="true">
          {initial(row.name)}
        </span>
        <span className="fa-card-text">
          <span className="fa-card-top">
            <b>{row.name}</b>
            <span className="fa-due" data-group={group ?? row.state}>
              {ended ? FOLLOW_STATE[row.state] : dueText(row.due, today)}
            </span>
          </span>
          <small>{askOf(row) || row.fileNo}</small>
          <span className="fa-card-next">{ended ? (row.last ?? "") : (row.nextStep ?? row.last ?? FOLLOW_STATE[row.state])}</span>
        </span>
      </Link>
      {callable && row.phone && !ended && (
        <a className="fa-call" href={telOf(row.phone)} aria-label={`اتصل بـ ${row.name}`}>
          <PhoneIcon />
        </a>
      )}
    </li>
  );
}

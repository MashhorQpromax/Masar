import Link from "next/link";
import { BROKER_FILE_SAID } from "@/copy/brokers";
import { amountParts, initial } from "@/copy/format";
import { dueText, FOLLOW_KIND, FOLLOW_STATE, withText } from "@/copy/follow";
import { groupOf } from "@/domain/follow";
import type { FollowRow } from "@/server/follow/service";
import { PhoneIcon } from "./art";

/** What is asked for, piece by piece: the kind of financing, then how much. */
function askParts(row: Pick<FollowRow, "kind" | "amount">): string[] {
  const amount = row.amount ? amountParts(row.amount) : null;
  return [row.kind && FOLLOW_KIND[row.kind], amount && `${amount.figure} ${amount.unit}`].filter((piece): piece is string => !!piece);
}

/** "رهن عقاري · 800,000 ريال" */
export const askOf = (row: Pick<FollowRow, "kind" | "amount">): string => askParts(row).join(" · ");

export const telOf = (phone: string): string => `tel:+${phone}`;
export const waOf = (phone: string): string => `https://wa.me/${phone}`;

/** What a broker last sent on a request, as the office reads it in a line. */
export const brokerSaid = (row: Pick<FollowRow, "last" | "lastKind">): string | null => (!row.last ? null : row.lastKind === "broker_file" ? BROKER_FILE_SAID.theirs(row.last) : row.last);

/** The colour a request's first letter takes: coral when it is late, the sun when it is for today. */
const TONE = { late: "bad", today: "hot" } as const;

/**
 * One request in a list: who and when on one line, then what they ask for and what comes next. The
 * call button is beside it, not inside it. A card says who the request is with (`team`) where the
 * list mixes hands and it is not with the reader. A request its broker wrote on last (`spoke`) shows
 * the broker's words, because answering them is what comes next.
 */
export function RequestCard({ row, today, index, callable, team = false, spoke = false }: { row: FollowRow; today: string; index: number; callable: boolean; team?: boolean; spoke?: boolean }) {
  const ended = row.state === "won" || row.state === "lost";
  const group = ended ? null : groupOf(row.due, today);
  const tone = spoke ? "hot" : group === "late" || group === "today" ? TONE[group] : undefined;
  // Who it came through and who it is with come first. Each piece is shown whole or left out: a line
  // that runs out of room loses the amount, never half of it.
  const ask = askParts(row);
  const about = [spoke && row.source ? `عن طريق ${row.source}` : null, team && !ended ? withText(row.owner) : null, ...(ask.length ? ask : [row.fileNo])].filter((piece): piece is string => !!piece);
  const fresh = spoke && row.state === "new" && !row.due;
  return (
    <li className="fa-card" data-group={group ?? row.state} style={{ animationDelay: `${Math.min(index, 10) * 0.05}s` }}>
      <Link className="fa-card-main" href={`/app/${row.id}`} data-tone={tone}>
        <span className="avatar" aria-hidden="true">
          {initial(row.name)}
        </span>
        <span className="fa-card-text">
          <span className="fa-card-top">
            <b>{row.name}</b>
            <span className="fa-due" data-group={fresh ? "today" : (group ?? row.state)}>
              {ended ? FOLLOW_STATE[row.state] : fresh ? FOLLOW_STATE.new : dueText(row.due, today)}
            </span>
          </span>
          <small className="fa-about">
            {about.map((piece, at) => (
              <span key={at}>{piece}</span>
            ))}
          </small>
          <span className="fa-card-next">{(spoke ? brokerSaid(row) : null) ?? (ended ? (row.last ?? "") : (row.nextStep ?? row.last ?? FOLLOW_STATE[row.state]))}</span>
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

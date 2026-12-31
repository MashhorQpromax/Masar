import Link from "next/link";
import { BROKER_STANDING, BROKER_STANDING_SAY } from "@/copy/brokers";
import { FOLLOW_KIND } from "@/copy/follow";
import { amountParts, initial } from "@/copy/format";
import { brokersMove, type BrokerStanding } from "@/domain/brokers";
import type { BrokerRow } from "@/server/brokers/portal";

/** "رهن عقاري · 800,000 ريال · جدة" */
export function askOf(row: Pick<BrokerRow, "kind" | "amount" | "city">): string {
  const amount = row.amount ? amountParts(row.amount) : null;
  return [row.kind && FOLLOW_KIND[row.kind], amount && `${amount.figure} ${amount.unit}`, row.city].filter(Boolean).join(" · ");
}

/** The colour a state takes: the sun when the next move is the broker's, navy when it is done. */
export const toneOf = (standing: BrokerStanding): string => (brokersMove(standing) ? "today" : standing === "done" ? "won" : standing === "closed" ? "lost" : "ahead");

/** One request in a broker's list: what it is, where it stands, and the office's last word about it. */
export function BrokerCard({ row, href, index }: { row: BrokerRow; href: string; index: number }) {
  return (
    <li className="fa-card" data-group={toneOf(row.standing)} style={{ animationDelay: `${Math.min(index, 10) * 0.05}s` }}>
      <Link className="fa-card-main" href={href} data-tone={brokersMove(row.standing) ? "hot" : undefined}>
        <span className="avatar" aria-hidden="true">
          {initial(row.name)}
        </span>
        <span className="fa-card-text">
          <span className="fa-card-top">
            <b>{row.name}</b>
            <span className="fa-due" data-group={toneOf(row.standing)}>
              {BROKER_STANDING[row.standing]}
            </span>
          </span>
          <small>{askOf(row)}</small>
          <span className="fa-card-next">{row.word ?? BROKER_STANDING_SAY[row.standing]}</span>
        </span>
      </Link>
    </li>
  );
}

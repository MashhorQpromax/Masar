import { isFollowState, type FollowState } from "../follow";

/**
 * A broker's side of the office: someone outside it who brings requests and follows them through a
 * link of their own. Pure: what a broker is told about a request, and how much a link may do in a day.
 */

/** A link's token as the office issues it. Anything else is not looked up at all. */
export const BROKER_TOKEN = /^[A-Za-z0-9_-]{32}$/;

/** Where a link leads: the broker's own page. */
export const brokerPath = (token: string): string => `/b/${token}`;

/**
 * Where a request stands as its broker is told. It follows the office's own state and says less:
 * who the next move is with, never what the office wrote for itself.
 */
export const BROKER_STANDINGS = ["received", "studying", "papers", "waiting", "done", "closed"] as const;
export type BrokerStanding = (typeof BROKER_STANDINGS)[number];

const STANDING: Record<FollowState, BrokerStanding> = {
  new: "received",
  studying: "studying",
  waiting_docs: "papers",
  waiting_reply: "waiting",
  won: "done",
  lost: "closed",
};

/** A file that was never followed in the app is one the office holds and has not started on. */
export const standingOf = (state: string | null): BrokerStanding => (isFollowState(state) ? STANDING[state] : "received");

/** Whether the request has ended, either way. */
export const standingEnded = (standing: BrokerStanding): boolean => standing === "done" || standing === "closed";

/** Whether the next move is the broker's own: the office asked them for papers. */
export const brokersMove = (standing: BrokerStanding): boolean => standing === "papers";

/**
 * The order a broker reads their list in: what waits on them first, then what moved last, and what
 * ended after everything that is still open.
 */
export function byBrokerOrder(a: { standing: BrokerStanding; touchedAt: Date }, b: { standing: BrokerStanding; touchedAt: Date }): number {
  const rank = (row: { standing: BrokerStanding }) => (standingEnded(row.standing) ? 2 : brokersMove(row.standing) ? 0 : 1);
  return rank(a) - rank(b) || b.touchedAt.getTime() - a.touchedAt.getTime();
}

/**
 * What one link may do in a day. A link is a key anyone holding it can use, so a link in the wrong
 * hands is kept from flooding the office with requests, words or files until it is stopped.
 */
export const BROKER_DAILY = { requests: 30, words: 150, files: 30 } as const;

/** The kinds of line a broker reads and writes on a request. Everything else on a file is the office's own. */
export const BROKER_LINES = ["from_broker", "broker_file", "to_broker"] as const;
export type BrokerLineKind = (typeof BROKER_LINES)[number];
export const isBrokerLine = (kind: string): kind is BrokerLineKind => (BROKER_LINES as readonly string[]).includes(kind);
/** A line the broker wrote or sent themselves. */
export const fromBroker = (kind: string): boolean => kind === "from_broker" || kind === "broker_file";

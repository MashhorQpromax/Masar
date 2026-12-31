import { isFollowState, type FollowState } from "../follow";

/**
 * A broker's side of the office: someone outside it who brings requests and follows them from an
 * account of their own. Pure: where a broker's account stands, what a broker is told about a
 * request, and how much one account may send in a day.
 */

/** A broker's own pages: their requests, and the door they sign in at. */
export const BROKER_HOME = "/b";
export const BROKER_LOGIN = "/b/login";
export const BROKER_ACCOUNT = "/b/me";
export const BROKER_NEW = "/b/new";
/** One of a broker's requests. */
export const brokerRequestPath = (clientId: number): string => `/b/r/${clientId}`;

/** An invitation's token as the office issues it. Anything else is not looked up at all. */
export const INVITE_TOKEN = /^[A-Za-z0-9_-]{32}$/;
/** Where an invitation leads: the page a broker chooses their password on. */
export const invitePath = (token: string): string => `/b/start/${token}`;
/** How long an invitation waits for its broker. */
export const INVITE_DAYS = 7;
/** How long a broker stays signed in on a device. */
export const BROKER_SESSION_DAYS = 30;

/**
 * Where a broker stands with their account, as the office reads it: stopped by the office, locked for
 * a while after wrong passwords, signed up and working, invited and not yet in, or left with an
 * invitation that ran out.
 */
export const BROKER_ACCESS = ["stopped", "locked", "in", "invited", "lapsed"] as const;
export type BrokerAccess = (typeof BROKER_ACCESS)[number];

export function accessOf(broker: { active: boolean; hasPassword: boolean; inviteExpiresAt: Date | null; lockedUntil: Date | null }, now: Date): BrokerAccess {
  if (!broker.active) return "stopped";
  if (broker.hasPassword) return broker.lockedUntil && broker.lockedUntil > now ? "locked" : "in";
  return broker.inviteExpiresAt && broker.inviteExpiresAt > now ? "invited" : "lapsed";
}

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
 * What one account may send in a day. A password can reach the wrong hands, so an account is kept
 * from flooding the office with requests, words or files until it is stopped.
 */
export const BROKER_DAILY = { requests: 30, words: 150, files: 30 } as const;

/** The kinds of line a broker reads and writes on a request. Everything else on a file is the office's own. */
export const BROKER_LINES = ["from_broker", "broker_file", "to_broker"] as const;
export type BrokerLineKind = (typeof BROKER_LINES)[number];
export const isBrokerLine = (kind: string): kind is BrokerLineKind => (BROKER_LINES as readonly string[]).includes(kind);
/** A line the broker wrote or sent themselves. */
export const fromBroker = (kind: string): boolean => kind === "from_broker" || kind === "broker_file";

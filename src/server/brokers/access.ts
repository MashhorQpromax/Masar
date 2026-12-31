import "server-only";
import { and, asc, eq, gt, lt, ne, sql } from "drizzle-orm";
import { passwordProblem, type PasswordProblem } from "@/domain/auth";
import { BROKER_SESSION_DAYS, INVITE_TOKEN } from "@/domain/brokers";
import { normalizePhone } from "@/domain/shared/phone";
import { hashPassword, spendPasswordCheck, verifyPassword } from "../auth/password";
import { newToken, tokenHash } from "../auth/secret";
import type { Issued } from "../auth/sessions";
import { addressBlocked, LOCK_MINUTES, MAX_FAILURES, type Origin } from "../auth/signin";
import type { Db, Tx } from "../db/client";
import { auditLog, brokers, brokerSessions } from "../db/schema";
import { DomainError } from "../shared/errors";
import type { BrokerSelf } from "./portal";

/**
 * The brokers' door. A broker signs in with their mobile and a password they chose themselves from
 * an invitation the office sent them. Their sessions live in a table of their own and are read by
 * nothing but this file, so a broker's cookie opens no door of the office and the office's cookie
 * opens nothing here. The limits are the office's own: the same count of wrong passwords locks an
 * account for the same while, and failures at either door close both to the address they came from.
 */

const DAY = 86_400_000;

/** Why a broker's sign-in was refused. One answer covers a wrong password, a number nobody has, a stopped broker and one who never chose a password. */
export type BrokerRefusal = "BAD_CREDENTIALS" | "LOCKED" | "TOO_MANY";
export type BrokerSignIn = { status: "signed_in"; broker: BrokerSelf; session: Issued } | { status: "refused"; refusal: BrokerRefusal };
export type InviteAnswer = { status: "signed_in"; broker: BrokerSelf; session: Issued } | { status: "refused"; refusal: "INVITE_CLOSED" | PasswordProblem };

/** A token as a browser would send it: short, and made of the characters we issue. */
const plausible = (token: string | null | undefined): token is string => !!token && /^[A-Za-z0-9_-]{20,100}$/.test(token);

const isLocked = (broker: { lockedUntil: Date | null }, now: Date): boolean => !!broker.lockedUntil && broker.lockedUntil > now;

/**
 * A line in the log for what happened at this door. Nobody of the office did it, so the line names
 * the broker it is about and says which door it was. Nothing typed at the door is kept: not the
 * password, and not the mobile of a number that has no account.
 */
function note(tx: Tx, origin: Origin, now: Date, action: string, brokerId: number | null, details?: Record<string, unknown>) {
  return tx.insert(auditLog).values({
    userId: null,
    action,
    entity: brokerId == null ? null : "broker",
    entityId: brokerId,
    details: { ...details, door: "broker" },
    ip: origin.ip,
    createdAt: now,
  });
}

/** Counts one wrong password against a broker and locks the account at the fifth. One statement, so two tries at once both count. */
async function countFailure(db: Db, brokerId: number, origin: Origin, now: Date, method: string): Promise<void> {
  const until = new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString();
  await db.transaction(async (tx) => {
    await tx
      .update(brokers)
      .set({
        failedLogins: sql`case when ${brokers.failedLogins} + 1 >= ${MAX_FAILURES} then 0 else ${brokers.failedLogins} + 1 end`,
        lockedUntil: sql`case when ${brokers.failedLogins} + 1 >= ${MAX_FAILURES} then ${until}::timestamptz else ${brokers.lockedUntil} end`,
      })
      .where(eq(brokers.id, brokerId));
    await note(tx, origin, now, "login_failed", brokerId, { method });
  });
}

async function issueSession(tx: Tx, brokerId: number, origin: Origin, now: Date): Promise<Issued> {
  const token = newToken();
  const expiresAt = new Date(now.getTime() + BROKER_SESSION_DAYS * DAY);
  await tx.insert(brokerSessions).values({ tokenHash: tokenHash(token), brokerId, expiresAt, ip: origin.ip, userAgent: origin.userAgent?.slice(0, 300) ?? null, createdAt: now });
  return { token, expiresAt };
}

/** Mobile and password. */
export async function signInBroker(db: Db, args: { phone: string; password: string; origin: Origin; now?: Date }): Promise<BrokerSignIn> {
  const now = args.now ?? new Date();
  const { origin } = args;
  if (await addressBlocked(db, origin.ip, now)) return { status: "refused", refusal: "TOO_MANY" };

  const phone = normalizePhone(args.phone);
  const [broker] = phone ? await db.select().from(brokers).where(eq(brokers.phone, phone)) : [];
  // One answer after the same work, whoever is asking about: the form cannot be used to learn which numbers are brokers.
  if (!broker || !broker.active || !broker.passwordHash) {
    await spendPasswordCheck(args.password);
    await note(db, origin, now, "login_failed", broker?.id ?? null, broker ? { method: "password", ...(broker.active ? { unset: true } : { inactive: true }) } : undefined);
    return { status: "refused", refusal: "BAD_CREDENTIALS" };
  }
  if (isLocked(broker, now)) return { status: "refused", refusal: "LOCKED" };
  if (!(await verifyPassword(args.password, broker.passwordHash))) {
    await countFailure(db, broker.id, origin, now, "password");
    return { status: "refused", refusal: "BAD_CREDENTIALS" };
  }
  return db.transaction(async (tx) => {
    await tx.update(brokers).set({ failedLogins: 0, lockedUntil: null, lastLoginAt: now }).where(eq(brokers.id, broker.id));
    await tx.delete(brokerSessions).where(lt(brokerSessions.expiresAt, now));
    const session = await issueSession(tx, broker.id, origin, now);
    await note(tx, origin, now, "login", broker.id, { method: "password" });
    return { status: "signed_in", broker: { id: broker.id, name: broker.name }, session };
  });
}

/** The broker a cookie token opens, when the session has not run out and the broker still works. */
export async function readBrokerSession(db: Db, token: string | null | undefined, now: Date): Promise<BrokerSelf | null> {
  if (!plausible(token)) return null;
  const [row] = await db
    .select({ id: brokers.id, name: brokers.name })
    .from(brokerSessions)
    .innerJoin(brokers, eq(brokers.id, brokerSessions.brokerId))
    .where(and(eq(brokerSessions.tokenHash, tokenHash(token)), gt(brokerSessions.expiresAt, now), eq(brokers.active, true)));
  return row ?? null;
}

/** Ends the session a cookie token opens, and records who left. */
export async function signOutBroker(db: Db, args: { token: string | null | undefined; origin: Origin; now?: Date }): Promise<void> {
  const { token } = args;
  if (!plausible(token)) return;
  const now = args.now ?? new Date();
  await db.transaction(async (tx) => {
    const [gone] = await tx.delete(brokerSessions).where(eq(brokerSessions.tokenHash, tokenHash(token))).returning({ brokerId: brokerSessions.brokerId });
    if (gone) await note(tx, args.origin, now, "logout", gone.brokerId);
  });
}

/** Who an invitation is for, as the page that opens it shows them. */
export interface Invited {
  id: number;
  name: string;
  phone: string;
}

/**
 * Who an invitation is for. Null for anything that is not a working broker's invitation still
 * waiting. Reading it uses nothing up: a messaging app that fetches the address to show a preview
 * of it leaves the invitation as it was.
 */
export async function readInvite(db: Db, args: { token: string; now?: Date }): Promise<Invited | null> {
  if (typeof args.token !== "string" || !INVITE_TOKEN.test(args.token)) return null;
  const [row] = await db
    .select({ id: brokers.id, name: brokers.name, phone: brokers.phone })
    .from(brokers)
    .where(and(eq(brokers.inviteHash, tokenHash(args.token)), gt(brokers.inviteExpiresAt, args.now ?? new Date()), eq(brokers.active, true)));
  return row ?? null;
}

/**
 * A broker chooses their password from their invitation, and is signed in. The invitation is taken
 * in the same statement that keeps the password, so it works once: a second use of the same address,
 * even at the same moment, finds nothing.
 */
export async function acceptInvite(db: Db, args: { token: string; password: string; origin: Origin; now?: Date }): Promise<InviteAnswer> {
  const now = args.now ?? new Date();
  const invited = await readInvite(db, { token: args.token, now });
  if (!invited) return { status: "refused", refusal: "INVITE_CLOSED" };
  const problem = passwordProblem(args.password);
  if (problem) return { status: "refused", refusal: problem };
  const passwordHash = await hashPassword(args.password);
  return db.transaction(async (tx): Promise<InviteAnswer> => {
    const [taken] = await tx
      .update(brokers)
      .set({ passwordHash, inviteSeed: null, inviteHash: null, inviteExpiresAt: null, failedLogins: 0, lockedUntil: null, lastLoginAt: now, updatedAt: now })
      .where(and(eq(brokers.id, invited.id), eq(brokers.inviteHash, tokenHash(args.token)), gt(brokers.inviteExpiresAt, now), eq(brokers.active, true)))
      .returning({ id: brokers.id, name: brokers.name });
    if (!taken) return { status: "refused", refusal: "INVITE_CLOSED" };
    await tx.delete(brokerSessions).where(eq(brokerSessions.brokerId, taken.id));
    const session = await issueSession(tx, taken.id, args.origin, now);
    await note(tx, args.origin, now, "broker.password", taken.id, { via: "invite" });
    await note(tx, args.origin, now, "login", taken.id, { method: "invite" });
    return { status: "signed_in", broker: taken, session };
  });
}

/**
 * A broker changes their own password. The one they have is asked first, and a wrong one counts
 * against the account as it does at the door. Every other device of theirs is signed out, so a
 * password changed because a phone was lost signs that phone out too.
 */
export async function changeBrokerPassword(
  db: Db,
  args: { broker: BrokerSelf; current: string; next: string; sessionToken: string | null | undefined; origin: Origin; now?: Date },
): Promise<void> {
  const now = args.now ?? new Date();
  const problem = passwordProblem(args.next);
  if (problem) throw new DomainError(problem);
  const [row] = await db
    .select()
    .from(brokers)
    .where(and(eq(brokers.id, args.broker.id), eq(brokers.active, true)));
  if (!row?.passwordHash) throw new DomainError("NOT_FOUND", `broker ${args.broker.id}`);
  if (isLocked(row, now)) throw new DomainError("LOCKED");
  if (!(await verifyPassword(args.current, row.passwordHash))) {
    await countFailure(db, row.id, args.origin, now, "password_change");
    throw new DomainError("WRONG_PASSWORD");
  }
  const passwordHash = await hashPassword(args.next);
  const keep = plausible(args.sessionToken) ? tokenHash(args.sessionToken) : null;
  await db.transaction(async (tx) => {
    await tx.update(brokers).set({ passwordHash, failedLogins: 0, updatedAt: now }).where(eq(brokers.id, row.id));
    await tx.delete(brokerSessions).where(keep ? and(eq(brokerSessions.brokerId, row.id), ne(brokerSessions.tokenHash, keep)) : eq(brokerSessions.brokerId, row.id));
    await note(tx, args.origin, now, "broker.password", row.id, { via: "change" });
  });
}

/** What a broker's own account page shows of them: the mobile they sign in with. */
export async function brokerAccount(db: Db, broker: BrokerSelf): Promise<{ phone: string } | null> {
  const [row] = await db.select({ phone: brokers.phone }).from(brokers).where(eq(brokers.id, broker.id));
  return row ?? null;
}

/** Marks that a broker opened their list, so the office can tell who is using their account. */
export async function brokerSeen(db: Db, broker: BrokerSelf, now: Date = new Date()): Promise<void> {
  await db.update(brokers).set({ lastSeenAt: now }).where(eq(brokers.id, broker.id));
}

/**
 * Who is there on a build without a database. It has no accounts and nobody signs in: its first
 * made-up broker stands in, the way its made-up manager stands in for the office.
 */
export async function demoBroker(db: Db): Promise<BrokerSelf | null> {
  const [first] = await db.select({ id: brokers.id, name: brokers.name }).from(brokers).where(eq(brokers.active, true)).orderBy(asc(brokers.id)).limit(1);
  return first ?? null;
}

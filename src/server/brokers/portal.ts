import "server-only";
import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { BROKER_DAILY, BROKER_LINES, BROKER_TOKEN, byBrokerOrder, fromBroker, standingOf, type BrokerStanding } from "@/domain/brokers";
import { INBOX_PAPER, TRAY_MAX_FILES } from "@/domain/documents";
import { FOLLOW_KINDS, isFollowKind, type FollowKind } from "@/domain/follow";
import { tokenHash } from "../auth/secret";
import type { Db, Tx } from "../db/client";
import { brokers, clients, documentFiles, notes } from "../db/schema";
import { keepFile } from "../documents/service";
import { openRequest, todayIn } from "../follow/service";
import { audit } from "../shared/audit";
import { DomainError } from "../shared/errors";

/**
 * A broker's own side. Nobody is signed in here: the link is the key. Every read and every write
 * below takes the broker the link opened and looks only at files that carry that broker's number,
 * so no request of another broker, and no file of the office's own, can be reached from a link.
 */
export interface BrokerSelf {
  id: number;
  name: string;
}

/** Who a link opens. Null for anything that is not a working broker's link. `count` marks one visit. */
export async function openBroker(db: Db, args: { token: string; now?: Date; count?: boolean }): Promise<BrokerSelf | null> {
  if (!BROKER_TOKEN.test(args.token)) return null;
  const [broker] = await db
    .select({ id: brokers.id, name: brokers.name })
    .from(brokers)
    .where(and(eq(brokers.tokenHash, tokenHash(args.token)), eq(brokers.active, true)));
  if (!broker) return null;
  if (args.count) {
    await db
      .update(brokers)
      .set({ views: sql`${brokers.views} + 1`, lastViewAt: args.now ?? new Date() })
      .where(eq(brokers.id, broker.id));
  }
  return broker;
}

/** A request as its broker sees it: what they asked for, where it stands, and the office's last word to them. */
export interface BrokerRow {
  id: number;
  name: string;
  kind: FollowKind | null;
  amount: number | null;
  city: string | null;
  standing: BrokerStanding;
  touchedAt: Date;
  /** The last thing the office wrote to the broker about it. */
  word: string | null;
}

const columns = { id: clients.id, name: clients.fullName, kind: clients.followKind, amount: clients.requestedAmount, city: clients.city, state: clients.followState, touchedAt: clients.updatedAt };

const rowOf = (raw: { id: number; name: string; kind: string | null; amount: number | null; city: string | null; state: string | null; touchedAt: Date }, word: string | null): BrokerRow => ({
  id: raw.id,
  name: raw.name,
  kind: isFollowKind(raw.kind) ? raw.kind : null,
  amount: raw.amount,
  city: raw.city,
  standing: standingOf(raw.state),
  touchedAt: raw.touchedAt,
  word,
});

/** The broker's requests: what waits on them first, then what moved last. */
export async function brokerRequests(db: Db, broker: BrokerSelf): Promise<BrokerRow[]> {
  const found = await db.select(columns).from(clients).where(eq(clients.brokerId, broker.id)).orderBy(desc(clients.updatedAt)).limit(300);
  if (!found.length) return [];
  const words = await db
    .selectDistinctOn([notes.clientId], { clientId: notes.clientId, body: notes.body })
    .from(notes)
    .where(
      and(
        inArray(
          notes.clientId,
          found.map((row) => row.id),
        ),
        eq(notes.brokerId, broker.id),
        eq(notes.kind, "to_broker"),
      ),
    )
    .orderBy(notes.clientId, desc(notes.id));
  const word = new Map(words.map((row) => [row.clientId, row.body]));
  return found.map((row) => rowOf(row, word.get(row.id) ?? null)).sort(byBrokerOrder);
}

/** One line of the talk between a broker and the office. */
export interface BrokerSaid {
  id: number;
  /** Written or sent by the broker; otherwise by the office. */
  mine: boolean;
  /** A file the broker sent: the body is its name. */
  file: boolean;
  body: string;
  at: Date;
}

export interface BrokerCard extends BrokerRow {
  /** Oldest first, as a talk reads. */
  thread: BrokerSaid[];
}

/** The file of one of the broker's own requests. Anything else is not theirs to know of. */
async function theirFile(tx: Tx, broker: BrokerSelf, clientId: number) {
  const [file] = await tx
    .select(columns)
    .from(clients)
    .where(and(eq(clients.id, clientId), eq(clients.brokerId, broker.id)));
  return file ?? null;
}

/** One request of the broker's with the talk about it. Null when it is not theirs. */
export async function brokerRequest(db: Db, broker: BrokerSelf, clientId: number): Promise<BrokerCard | null> {
  const file = await theirFile(db, broker, clientId);
  if (!file) return null;
  const lines = await db
    .select({ id: notes.id, kind: notes.kind, body: notes.body, at: notes.createdAt })
    .from(notes)
    .where(and(eq(notes.clientId, file.id), eq(notes.brokerId, broker.id), inArray(notes.kind, [...BROKER_LINES])))
    .orderBy(desc(notes.id))
    .limit(120);
  const thread = lines.reverse().map((said) => ({ id: said.id, mine: fromBroker(said.kind), file: said.kind === "broker_file", body: said.body, at: said.at }));
  const word = [...thread].reverse().find((said) => !said.mine)?.body ?? null;
  return { ...rowOf(file, word), thread };
}

/** The moment today began in Riyadh. */
const dayStart = (now: Date): Date => new Date(`${todayIn(now)}T00:00:00+03:00`);

const text = (max: number) =>
  z
    .string()
    .max(max * 4)
    .nullish()
    .transform((value) => value?.replace(/[ \t]+/g, " ").trim().slice(0, max) || null);

const submitSchema = z.object({
  name: z.string().max(500),
  phone: text(30),
  city: text(60),
  kind: z.enum(FOLLOW_KINDS).nullable(),
  amount: z.number().min(0).max(100_000_000_000).nullable(),
  said: text(1000),
});

/**
 * A request the broker sends in themselves. It lands with the office as a new request nobody has
 * taken, tied to the broker, with what they wrote as the first line of the talk.
 */
export async function brokerSubmit(db: Db, args: { broker: BrokerSelf; input: unknown; ip?: string | null; now?: Date }): Promise<{ clientId: number }> {
  const parsed = submitSchema.safeParse(args.input);
  if (!parsed.success) throw new DomainError("INVALID_INPUT", parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  const input = parsed.data;
  // The office starts from what the broker says the client wants: a name alone is not a request.
  if (!input.said || [...input.said].length < 3) throw new DomainError("BROKER_EMPTY");
  const now = args.now ?? new Date();
  const [sent] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(clients)
    .where(and(eq(clients.brokerId, args.broker.id), gte(clients.createdAt, dayStart(now))));
  if ((sent?.n ?? 0) >= BROKER_DAILY.requests) throw new DomainError("BROKER_LIMIT", `broker ${args.broker.id}`);
  const actor = { userId: null, ip: args.ip ?? null };
  const { clientId } = await openRequest(db, {
    input: { name: input.name, phone: input.phone, city: input.city, kind: input.kind, amount: input.amount, source: null, said: input.said, nextStep: null, due: null },
    actor,
    now,
    brokerId: args.broker.id,
    byBroker: true,
  });
  return { clientId };
}

/** How many lines of a kind the broker wrote today, across their requests. */
async function writtenToday(tx: Tx, broker: BrokerSelf, kind: "from_broker" | "broker_file", now: Date): Promise<number> {
  const [row] = await tx
    .select({ n: sql<number>`count(*)::int` })
    .from(notes)
    .where(and(eq(notes.brokerId, broker.id), eq(notes.kind, kind), gte(notes.createdAt, dayStart(now))));
  return row?.n ?? 0;
}

/** A word from the broker on one of their requests. It waits there for the office to answer. */
export async function brokerSay(db: Db, args: { broker: BrokerSelf; clientId: number; text: unknown; ip?: string | null; now?: Date }): Promise<void> {
  const said = text(1000).safeParse(args.text);
  if (!said.success || !said.data) throw new DomainError("NOTE_EMPTY");
  const body = said.data;
  const now = args.now ?? new Date();
  const actor = { userId: null, ip: args.ip ?? null };
  await db.transaction(async (tx) => {
    const file = await theirFile(tx, args.broker, args.clientId);
    if (!file) throw new DomainError("NOT_FOUND", `client ${args.clientId}`);
    if ((await writtenToday(tx, args.broker, "from_broker", now)) >= BROKER_DAILY.words) throw new DomainError("BROKER_LIMIT", `broker ${args.broker.id}`);
    await tx.insert(notes).values({ clientId: file.id, kind: "from_broker", body, userId: null, brokerId: args.broker.id, createdAt: now });
    await tx.update(clients).set({ updatedAt: now }).where(eq(clients.id, file.id));
    await audit(tx, actor, "client.broker_said", "client", file.id, { broker: args.broker.id });
  });
}

/**
 * A file the broker sends for one of their requests. It is checked by its own bytes and goes to the
 * tray of the file, where the office puts it under its paper. The broker is shown its name in the
 * talk and nothing of what the file holds is ever sent back to them.
 */
export async function brokerFile(db: Db, args: { broker: BrokerSelf; clientId: number; file: { name: string; bytes: Uint8Array }; ip?: string | null; now?: Date }): Promise<void> {
  const now = args.now ?? new Date();
  const actor = { userId: null, ip: args.ip ?? null };
  await db.transaction(async (tx) => {
    const file = await theirFile(tx, args.broker, args.clientId);
    if (!file) throw new DomainError("NOT_FOUND", `client ${args.clientId}`);
    if ((await writtenToday(tx, args.broker, "broker_file", now)) >= BROKER_DAILY.files) throw new DomainError("UPLOAD_LIMIT", `broker ${args.broker.id}`);
    const { added, fileId } = await keepFile(tx, { clientId: file.id, code: INBOX_PAPER, ...args.file, actor, now, via: "broker", room: TRAY_MAX_FILES });
    if (!added) return;
    const [kept] = await tx.select({ name: documentFiles.name }).from(documentFiles).where(eq(documentFiles.id, fileId));
    await tx.insert(notes).values({ clientId: file.id, kind: "broker_file", body: kept?.name ?? args.file.name.slice(0, 120), userId: null, brokerId: args.broker.id, createdAt: now });
    await tx.update(clients).set({ updatedAt: now }).where(eq(clients.id, file.id));
  });
}

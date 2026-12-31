import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { HELD_PHONE_SAID, REOPENED_SAID, REOPENED_TO_BROKER } from "@/copy/follow";
import { can } from "@/domain/auth";
import { fromBroker } from "@/domain/brokers";
import { INBOX_PAPER, TRAY_MAX_FILES } from "@/domain/documents";
import { AFTER_EVENT, byDue, FOLLOW_ENDED, FOLLOW_EVENTS, FOLLOW_KINDS, FOLLOW_OPEN, isDay, isFollowKind, isFollowOpen, isFollowState, type FollowEnded, type FollowKind, type FollowState } from "@/domain/follow";
import { createClient, phoneFor } from "../clients/service";
import type { Db, Tx } from "../db/client";
import { brokers, clients, documentFiles, documents, notes, users } from "../db/schema";
import { openDealOf } from "../deals/service";
import { keepFile, openPaperFile, type OpenedFile } from "../documents/service";
import type { Actor } from "../shared/actor";
import { audit } from "../shared/audit";
import { riyadhDay } from "../shared/clock";
import { DomainError } from "../shared/errors";

/** The calendar day in Riyadh as yyyy-mm-dd, the form a follow-up's day is kept in. */
export const todayIn = (now: Date): string => riyadhDay(now).replaceAll("/", "-");

/**
 * Whose requests a person sees. Empty: every request. `only`: the requests in that person's own
 * hands, and the open ones nobody has taken, which anyone working the app may pick up.
 */
export interface Seen {
  only?: number;
}

const seenBy = (seen: Seen | undefined): SQL | undefined =>
  seen?.only == null ? undefined : or(eq(clients.ownerId, seen.only), and(isNull(clients.ownerId), inArray(clients.followState, [...FOLLOW_OPEN])));

/** The same rule for one file already read. A file out of sight is answered as one that does not exist. */
const within = (file: { ownerId: number | null; state: string | null }, seen: Seen | undefined): boolean =>
  seen?.only == null || file.ownerId === seen.only || (file.ownerId == null && isFollowOpen(file.state));

/** A request as the follow-up list shows it. */
export interface FollowRow {
  id: number;
  fileNo: string;
  name: string;
  phone: string | null;
  city: string | null;
  kind: FollowKind | null;
  amount: number | null;
  /** Who brought the request. */
  source: string | null;
  state: FollowState;
  nextStep: string | null;
  /** The day it is followed up next, yyyy-mm-dd. */
  due: string | null;
  touchedAt: Date;
  /** The person of the office the request is with. Null: nobody took it yet. */
  ownerId: number | null;
  owner: string | null;
  /** The broker who follows it through their link, when one does. */
  brokerId: number | null;
  /** The last thing written about it, and the kind of line it is. */
  last: string | null;
  lastKind: string | null;
  /** The last word about it is its broker's: it waits for the office to answer. */
  brokerSpoke: boolean;
}

const columns = {
  id: clients.id,
  fileNo: clients.fileNo,
  name: clients.fullName,
  phone: clients.phone,
  city: clients.city,
  kind: clients.followKind,
  amount: clients.requestedAmount,
  source: clients.source,
  state: clients.followState,
  nextStep: clients.nextStep,
  due: clients.nextStepDue,
  touchedAt: clients.updatedAt,
  ownerId: clients.ownerId,
  owner: users.name,
  brokerId: clients.brokerId,
};

type Raw = { [K in Exclude<keyof FollowRow, "last" | "lastKind" | "brokerSpoke">]: K extends "kind" | "state" ? string | null : FollowRow[K] };
interface Said {
  kind: string;
  body: string;
  /** The broker the line was written by or for. */
  brokerId: number | null;
}

const rowOf = (raw: Raw, last: Said | null): FollowRow => ({
  ...raw,
  kind: isFollowKind(raw.kind) ? raw.kind : null,
  state: isFollowState(raw.state) ? raw.state : "new",
  last: last?.body ?? null,
  lastKind: last?.kind ?? null,
  // A word from a broker who no longer follows the request waits on nobody: it is not an answer owed to the one who does.
  brokerSpoke: raw.brokerId != null && last != null && fromBroker(last.kind) && last.brokerId === raw.brokerId,
});

/** The last thing written on each of these files. */
async function lastSaid(db: Tx, clientIds: number[]): Promise<Map<number, Said>> {
  if (!clientIds.length) return new Map();
  const said = await db
    .selectDistinctOn([notes.clientId], { clientId: notes.clientId, kind: notes.kind, body: notes.body, brokerId: notes.brokerId })
    .from(notes)
    .where(inArray(notes.clientId, clientIds))
    .orderBy(notes.clientId, desc(notes.id));
  return new Map(said.map((row) => [row.clientId, { kind: row.kind, body: row.body, brokerId: row.brokerId }]));
}

/** Every request being followed, in the order it is worked through. `ended` gives the closed ones instead, the last closed first. */
export async function listFollow(db: Db, args: { ended?: boolean; seen?: Seen } = {}): Promise<FollowRow[]> {
  const found = await db
    .select(columns)
    .from(clients)
    .leftJoin(users, eq(users.id, clients.ownerId))
    .where(and(inArray(clients.followState, args.ended ? [...FOLLOW_ENDED] : [...FOLLOW_OPEN]), seenBy(args.seen)))
    .orderBy(desc(clients.updatedAt))
    .limit(args.ended ? 60 : 400);
  const said = await lastSaid(
    db,
    found.map((row) => row.id),
  );
  const rows = found.map((row) => rowOf(row, said.get(row.id) ?? null));
  return args.ended ? rows : rows.sort(byDue);
}

/**
 * The closed requests whose broker wrote last, the latest first. A word or a paper on a closed
 * request is how a broker asks for it to be looked at again, and nobody looks at closed requests: so
 * these are read with the open ones until the office answers the broker or opens the request again.
 */
export async function listAskedAgain(db: Db, seen?: Seen): Promise<FollowRow[]> {
  const lastKind = sql<string>`(select ${notes.kind} from ${notes} where ${notes.clientId} = ${clients.id} order by ${notes.id} desc limit 1)`;
  const found = await db
    .select(columns)
    .from(clients)
    .leftJoin(users, eq(users.id, clients.ownerId))
    .where(and(inArray(clients.followState, [...FOLLOW_ENDED]), isNotNull(clients.brokerId), inArray(lastKind, ["from_broker", "broker_file"]), seenBy(seen)))
    .orderBy(desc(clients.updatedAt))
    .limit(60);
  const said = await lastSaid(
    db,
    found.map((row) => row.id),
  );
  return found.map((row) => rowOf(row, said.get(row.id) ?? null)).filter((row) => row.brokerSpoke);
}

export interface FollowLine {
  id: number;
  kind: string;
  body: string;
  by: string | null;
  at: Date;
}

export interface FollowCard extends FollowRow {
  /** True when the file was never followed here: it shows, and the first word about it starts the follow-up. */
  fresh: boolean;
  /** The deal in progress on the same file, when there is one. */
  dealId: number | null;
  /** The broker who follows the request, and whether their link still opens. */
  broker: { id: number; name: string; active: boolean } | null;
  /** Newest first. */
  lines: FollowLine[];
  /** The files kept on the request, newest first. */
  files: { id: number; name: string }[];
}

export async function getFollow(db: Db, clientId: number, seen?: Seen): Promise<FollowCard | null> {
  const [raw] = await db.select(columns).from(clients).leftJoin(users, eq(users.id, clients.ownerId)).where(eq(clients.id, clientId));
  if (!raw || !within(raw, seen)) return null;
  const deal = await openDealOf(db, clientId);
  const [broker] = raw.brokerId == null ? [] : await db.select({ id: brokers.id, name: brokers.name, active: brokers.active }).from(brokers).where(eq(brokers.id, raw.brokerId));
  const lines = await db
    .select({ id: notes.id, kind: notes.kind, body: notes.body, by: users.name, at: notes.createdAt, brokerId: notes.brokerId })
    .from(notes)
    .leftJoin(users, eq(users.id, notes.userId))
    .where(eq(notes.clientId, clientId))
    .orderBy(desc(notes.id))
    .limit(60);
  const files = await db
    .select({ id: documentFiles.id, name: documentFiles.name })
    .from(documentFiles)
    .innerJoin(documents, eq(documents.id, documentFiles.docId))
    .where(eq(documents.clientId, clientId))
    .orderBy(desc(documentFiles.id))
    .limit(60);
  return { ...rowOf(raw, lines[0] ?? null), fresh: raw.state == null, dealId: deal?.id ?? null, broker: broker ?? null, lines, files };
}

/** How many requests were closed, for the door to them. */
export async function endedCount(db: Db, seen?: Seen): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(clients)
    .where(and(inArray(clients.followState, [...FOLLOW_ENDED]), seenBy(seen)));
  return row?.n ?? 0;
}

const line = (max: number) =>
  z
    .string()
    .max(max * 4)
    .nullish()
    .transform((value) => value?.replace(/[ \t]+/g, " ").trim().slice(0, max) || null);

const parsed = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const result = schema.safeParse(value);
  if (!result.success) throw new DomainError("INVALID_INPUT", result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  return result.data;
};

/** A day for the next follow-up: a real day, today or later. Null: none was set. */
function dueOf(day: string | null, today: string): string | null {
  if (!day) return null;
  if (!isDay(day) || day < today) throw new DomainError("FOLLOW_DAY", day);
  return day;
}

const requestSchema = z.object({
  name: z.string().transform((value) => value.replace(/\s+/g, " ").trim()).pipe(z.string().min(2).max(120)),
  phone: line(30),
  city: line(60),
  kind: z.enum(FOLLOW_KINDS).nullable(),
  amount: z.number().min(0).max(100_000_000_000).nullable(),
  source: line(80),
  said: line(1000),
  nextStep: line(160),
  due: line(10),
});

/**
 * Opens a file for a request that just arrived, to be followed. Only what is known is written: a
 * request often comes through a broker with a name and a number and nothing else.
 *
 * A request with a broker is one that broker follows through their link. When the broker sent it
 * themselves (`byBroker`) it belongs to nobody of the office until someone takes it, what they wrote
 * is the first line of the talk with them, and a number the office already holds on another file is
 * left off this one without a word to the broker: whose client anyone is stays with the office.
 */
export async function openRequest(
  db: Db,
  args: { input: unknown; actor: Actor; now?: Date; brokerId?: number | null; byBroker?: boolean; /** Who it is given to, when that is not the person writing it. Null: nobody yet. */ ownerId?: number | null },
): Promise<{ clientId: number; fileNo: string }> {
  const input = parsed(requestSchema, args.input);
  const now = args.now ?? new Date();
  const due = dueOf(input.due, todayIn(now));
  return db.transaction(async (tx) => {
    const [broker] = args.brokerId == null ? [] : await tx.select({ id: brokers.id, name: brokers.name }).from(brokers).where(eq(brokers.id, args.brokerId));
    if (args.brokerId != null && !broker) throw new DomainError("NOT_FOUND", `broker ${args.brokerId}`);
    if (args.byBroker && !broker) throw new DomainError("NO_BROKER");
    const given = args.ownerId !== undefined && args.ownerId !== args.actor.userId;
    if (given && args.ownerId != null && !(await teamOf(tx)).some((person) => person.id === args.ownerId)) throw new DomainError("ASSIGN_REFUSED", `user ${args.ownerId}`);

    let phone = input.phone;
    let heldBy: string | null = null;
    if (args.byBroker && phone) {
      try {
        await phoneFor(tx, { phone, clientId: null });
      } catch (error) {
        if (!(error instanceof DomainError) || error.code !== "PHONE_TAKEN") throw error;
        heldBy = error.params.fileNo ?? "";
        phone = null;
      }
    }

    const client = await createClient(tx, {
      input: { fullName: input.name, birthYear: null, sector: "gov", basicSalary: null, totalSalary: null, serviceMonths: null },
      phone,
      actor: args.actor,
      now,
    });
    await tx
      .update(clients)
      .set({
        city: input.city,
        source: broker?.name ?? input.source,
        brokerId: broker?.id ?? null,
        requestedAmount: input.amount,
        followKind: input.kind,
        followState: "new",
        nextStep: input.nextStep,
        nextStepDue: due,
        ...(given ? { ownerId: args.ownerId } : {}),
      })
      .where(eq(clients.id, client.id));
    if (input.said) {
      await tx
        .insert(notes)
        .values({ clientId: client.id, kind: args.byBroker ? "from_broker" : "follow", body: input.said, userId: args.actor.userId, brokerId: args.byBroker ? broker!.id : null, createdAt: now });
    }
    if (heldBy != null) await tx.insert(notes).values({ clientId: client.id, kind: "note", body: HELD_PHONE_SAID(heldBy), userId: null, createdAt: now });
    await audit(tx, args.actor, "client.follow", "client", client.id, { to: "new", opened: true, ...(broker ? { broker: broker.id } : {}), ...(args.byBroker ? { via: "broker" } : {}) });
    if (given) await audit(tx, args.actor, "client.assign", "client", client.id, { from: args.actor.userId, to: args.ownerId ?? null });
    return { clientId: client.id, fileNo: client.fileNo };
  });
}

const stepSchema = z.object({
  event: z.enum(FOLLOW_EVENTS).nullable(),
  /** What the event is said as, when one was picked. */
  eventSaid: line(200),
  said: line(1000),
  /** A word for the broker, which they read on their own page. */
  toBroker: line(600),
  state: z.enum(FOLLOW_OPEN).nullable(),
  nextStep: line(160),
  due: line(10),
});

/** The file a change is about, locked until the change is written, when the person may see it at all. */
async function fileFor(tx: Tx, clientId: number, seen: Seen | undefined) {
  const [client] = await tx
    .select({ id: clients.id, state: clients.followState, ownerId: clients.ownerId, brokerId: clients.brokerId })
    .from(clients)
    .where(eq(clients.id, clientId))
    .for("update");
  if (!client || !within(client, seen)) throw new DomainError("NOT_FOUND", `client ${clientId}`);
  return client;
}

/**
 * Writes down a follow-up: what happened, where it leaves the request, what comes next and when.
 * A picked event says where the request stands unless the person said otherwise. The first word
 * about a file that was never followed starts its follow-up, and whoever writes the first word about
 * a request nobody has taken, takes it.
 *
 * A word for the broker is kept apart from what the office writes for itself: the broker reads the
 * one and never the other. A word for the broker alone is an answer, not a follow-up: it leaves the
 * state, the next step and its day as they were. So it can be written on a closed request too, which
 * stays closed: it is how the office answers a broker who wrote about it after it ended.
 */
export async function logFollow(db: Db, args: { clientId: number; input: unknown; actor: Actor; now?: Date; seen?: Seen }): Promise<void> {
  const input = parsed(stepSchema, args.input);
  const now = args.now ?? new Date();
  const body = [input.event ? input.eventSaid : null, input.said].filter(Boolean).join(" ");
  if (!body && !input.toBroker) throw new DomainError("FOLLOW_EMPTY");
  // A word for the broker alone writes no day, so a day that came with it is not looked at.
  const due = body ? dueOf(input.due, todayIn(now)) : null;
  await db.transaction(async (tx) => {
    const client = await fileFor(tx, args.clientId, args.seen);
    const ended = client.state != null && !isFollowOpen(client.state);
    if (ended && body) throw new DomainError("FOLLOW_ENDED");
    if (input.toBroker && client.brokerId == null) throw new DomainError("NO_BROKER");
    const takes = client.ownerId == null && args.actor.userId != null;
    const taken = takes ? { ownerId: args.actor.userId } : {};
    if (!body) {
      await tx
        .update(clients)
        .set({ ...(ended ? {} : { followState: isFollowOpen(client.state) ? client.state : "new" }), updatedAt: now, ...taken })
        .where(eq(clients.id, client.id));
      await tx.insert(notes).values({ clientId: client.id, kind: "to_broker", body: input.toBroker!, userId: args.actor.userId, brokerId: client.brokerId, createdAt: now });
      await audit(tx, args.actor, "client.follow", "client", client.id, { toBroker: true, ...(takes ? { took: true } : {}) });
      return;
    }
    const state = input.state ?? (input.event ? AFTER_EVENT[input.event].state : isFollowOpen(client.state) ? client.state : "new");
    await tx
      .update(clients)
      .set({ followState: state, nextStep: input.nextStep, nextStepDue: due, updatedAt: now, ...taken })
      .where(eq(clients.id, client.id));
    // The word for the broker is written first, so the last line on the file stays the office's own account of what happened.
    if (input.toBroker) await tx.insert(notes).values({ clientId: client.id, kind: "to_broker", body: input.toBroker, userId: args.actor.userId, brokerId: client.brokerId, createdAt: now });
    await tx.insert(notes).values({ clientId: client.id, kind: "follow", body, userId: args.actor.userId, createdAt: now });
    await audit(tx, args.actor, "client.follow", "client", client.id, {
      from: client.state,
      to: state,
      ...(input.event ? { event: input.event } : {}),
      ...(takes ? { took: true } : {}),
      ...(input.toBroker ? { toBroker: true } : {}),
    });
  });
}

/**
 * Closes a request: done, or closed without a result, each with a word that stays on the file.
 * A file with a deal in progress is closed from the deal, where its money is. The reason is the
 * office's own; the broker reads only the word written for them. Closing a request nobody took
 * takes it, as the first word about it does.
 */
export async function closeFollow(
  db: Db,
  args: { clientId: number; outcome: FollowEnded; reason: string; toBroker?: string | null; actor: Actor; now?: Date; seen?: Seen },
): Promise<void> {
  const reason = args.reason.replace(/\s+/g, " ").trim().slice(0, 500);
  if (reason.length < 3) throw new DomainError("REASON_EMPTY");
  const toBroker = parsed(line(600), args.toBroker);
  const now = args.now ?? new Date();
  await db.transaction(async (tx) => {
    const client = await fileFor(tx, args.clientId, args.seen);
    if (client.state === args.outcome) return;
    if (await openDealOf(tx, client.id)) throw new DomainError("FOLLOW_DEAL");
    // Whoever closes a request nobody took has handled it: it is theirs, so they find it among the closed ones.
    const takes = client.ownerId == null && args.actor.userId != null;
    await tx
      .update(clients)
      .set({ followState: args.outcome, nextStep: null, nextStepDue: null, updatedAt: now, ...(takes ? { ownerId: args.actor.userId } : {}) })
      .where(eq(clients.id, client.id));
    // The word for the broker comes first, so the last line on a closed file is the reason it was closed.
    if (toBroker && client.brokerId != null) {
      await tx.insert(notes).values({ clientId: client.id, kind: "to_broker", body: toBroker, userId: args.actor.userId, brokerId: client.brokerId, createdAt: now });
    }
    await tx.insert(notes).values({ clientId: client.id, kind: "status", body: reason, userId: args.actor.userId, createdAt: now });
    await audit(tx, args.actor, "client.follow", "client", client.id, {
      from: client.state,
      to: args.outcome,
      ...(takes ? { took: true } : {}),
      ...(toBroker && client.brokerId != null ? { toBroker: true } : {}),
    });
  });
}

/**
 * Puts a closed request back among those being followed. Its broker last read that it was closed, so
 * they are told it is open again: their page shows it among the open ones from that moment.
 */
export async function reopenFollow(db: Db, args: { clientId: number; actor: Actor; now?: Date; seen?: Seen }): Promise<void> {
  const now = args.now ?? new Date();
  await db.transaction(async (tx) => {
    const client = await fileFor(tx, args.clientId, args.seen);
    if (client.state == null || isFollowOpen(client.state)) return;
    await tx.update(clients).set({ followState: "new", updatedAt: now }).where(eq(clients.id, client.id));
    if (client.brokerId != null) {
      await tx.insert(notes).values({ clientId: client.id, kind: "to_broker", body: REOPENED_TO_BROKER, userId: args.actor.userId, brokerId: client.brokerId, createdAt: now });
    }
    await tx.insert(notes).values({ clientId: client.id, kind: "status", body: REOPENED_SAID, userId: args.actor.userId, createdAt: now });
    await audit(tx, args.actor, "client.follow", "client", client.id, { from: client.state, to: "new" });
  });
}

/** A person of the office who can be given a request. */
export interface Teammate {
  id: number;
  name: string;
}

/** Everyone who works requests in the app and can still sign in, by name. */
export async function teamOf(db: Tx): Promise<Teammate[]> {
  const people = await db.select({ id: users.id, name: users.name, role: users.role }).from(users).where(eq(users.active, true)).orderBy(asc(users.name), asc(users.id));
  return people.filter((person) => can(person.role, "follow.work")).map(({ id, name }) => ({ id, name }));
}

/**
 * Takes a request nobody has taken. One that is already the person's own stays as it is; one that
 * someone else took in the meantime is refused, so two people do not follow the same request.
 */
export async function takeRequest(db: Db, args: { clientId: number; actor: Actor; seen?: Seen }): Promise<void> {
  const me = args.actor.userId;
  if (me == null) return;
  await db.transaction(async (tx) => {
    const client = await fileFor(tx, args.clientId, args.seen);
    if (client.ownerId === me) return;
    if (client.ownerId != null) throw new DomainError("FOLLOW_TAKEN");
    await tx.update(clients).set({ ownerId: me }).where(eq(clients.id, client.id));
    await audit(tx, args.actor, "client.assign", "client", client.id, { from: null, to: me, took: true });
  });
}

/** Gives a request to a person who works requests, or to nobody, which puts it back for anyone to take. */
export async function assignRequest(db: Db, args: { clientId: number; ownerId: number | null; actor: Actor }): Promise<void> {
  await db.transaction(async (tx) => {
    const client = await fileFor(tx, args.clientId, undefined);
    if (client.ownerId === args.ownerId) return;
    if (args.ownerId != null && !(await teamOf(tx)).some((person) => person.id === args.ownerId)) throw new DomainError("ASSIGN_REFUSED", `user ${args.ownerId}`);
    await tx.update(clients).set({ ownerId: args.ownerId }).where(eq(clients.id, client.id));
    await audit(tx, args.actor, "client.assign", "client", client.id, { from: client.ownerId, to: args.ownerId });
  });
}

/**
 * Keeps a file a person of the office adds to a request from the app. It goes to the tray of the
 * file, where it waits to be put under its paper.
 */
export async function addFollowFile(db: Db, args: { clientId: number; file: { name: string; bytes: Uint8Array }; actor: Actor; now?: Date; seen?: Seen }): Promise<void> {
  const now = args.now ?? new Date();
  await db.transaction(async (tx) => {
    const client = await fileFor(tx, args.clientId, args.seen);
    await keepFile(tx, { clientId: client.id, code: INBOX_PAPER, ...args.file, actor: args.actor, now, room: TRAY_MAX_FILES });
  });
}

/** A kept file of a request the person may see, with its contents. Every opening is recorded. Null when there is no such file for them. */
export async function openFollowFile(db: Db, args: { fileId: number; actor: Actor; seen?: Seen }): Promise<OpenedFile | null> {
  const [file] = await db
    .select({ ownerId: clients.ownerId, state: clients.followState })
    .from(documentFiles)
    .innerJoin(documents, eq(documents.id, documentFiles.docId))
    .innerJoin(clients, eq(clients.id, documents.clientId))
    .where(eq(documentFiles.id, args.fileId));
  if (!file || !within(file, args.seen)) return null;
  return openPaperFile(db, { fileId: args.fileId, actor: args.actor });
}

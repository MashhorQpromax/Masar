import "server-only";
import { desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { AFTER_EVENT, byDue, FOLLOW_ENDED, FOLLOW_EVENTS, FOLLOW_KINDS, FOLLOW_OPEN, isDay, isFollowKind, isFollowOpen, isFollowState, type FollowEnded, type FollowKind, type FollowState } from "@/domain/follow";
import { createClient } from "../clients/service";
import type { Db } from "../db/client";
import { clients, notes, users } from "../db/schema";
import { openDealOf } from "../deals/service";
import type { Actor } from "../shared/actor";
import { audit } from "../shared/audit";
import { riyadhDay } from "../shared/clock";
import { DomainError } from "../shared/errors";

/** The calendar day in Riyadh as yyyy-mm-dd, the form a follow-up's day is kept in. */
export const todayIn = (now: Date): string => riyadhDay(now).replaceAll("/", "-");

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
  /** The last thing written about it. */
  last: string | null;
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
};

type Raw = { [K in Exclude<keyof FollowRow, "last">]: K extends "kind" | "state" ? string | null : FollowRow[K] };

const rowOf = (raw: Raw, last: string | null): FollowRow => ({ ...raw, kind: isFollowKind(raw.kind) ? raw.kind : null, state: isFollowState(raw.state) ? raw.state : "new", last });

/** The last thing written on each of these files. */
async function lastSaid(db: Db, clientIds: number[]): Promise<Map<number, string>> {
  if (!clientIds.length) return new Map();
  const said = await db
    .selectDistinctOn([notes.clientId], { clientId: notes.clientId, body: notes.body })
    .from(notes)
    .where(inArray(notes.clientId, clientIds))
    .orderBy(notes.clientId, desc(notes.id));
  return new Map(said.map((row) => [row.clientId, row.body]));
}

/** Every request being followed, in the order it is worked through. `ended` gives the closed ones instead, the last closed first. */
export async function listFollow(db: Db, args: { ended?: boolean } = {}): Promise<FollowRow[]> {
  const found = await db
    .select(columns)
    .from(clients)
    .where(inArray(clients.followState, args.ended ? [...FOLLOW_ENDED] : [...FOLLOW_OPEN]))
    .orderBy(desc(clients.updatedAt))
    .limit(args.ended ? 60 : 400);
  const said = await lastSaid(
    db,
    found.map((row) => row.id),
  );
  const rows = found.map((row) => rowOf(row, said.get(row.id) ?? null));
  return args.ended ? rows : rows.sort(byDue);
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
  /** Newest first. */
  lines: FollowLine[];
}

export async function getFollow(db: Db, clientId: number): Promise<FollowCard | null> {
  const [raw] = await db.select(columns).from(clients).where(eq(clients.id, clientId));
  if (!raw) return null;
  const deal = await openDealOf(db, clientId);
  const lines = await db
    .select({ id: notes.id, kind: notes.kind, body: notes.body, by: users.name, at: notes.createdAt })
    .from(notes)
    .leftJoin(users, eq(users.id, notes.userId))
    .where(eq(notes.clientId, clientId))
    .orderBy(desc(notes.id))
    .limit(40);
  return { ...rowOf(raw, lines[0]?.body ?? null), fresh: raw.state == null, dealId: deal?.id ?? null, lines };
}

/** How many requests were closed, for the door to them. */
export async function endedCount(db: Db): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(clients).where(inArray(clients.followState, [...FOLLOW_ENDED]));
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
 */
export async function openRequest(db: Db, args: { input: unknown; actor: Actor; now?: Date }): Promise<{ clientId: number; fileNo: string }> {
  const input = parsed(requestSchema, args.input);
  const now = args.now ?? new Date();
  const due = dueOf(input.due, todayIn(now));
  return db.transaction(async (tx) => {
    const client = await createClient(tx, {
      input: { fullName: input.name, birthYear: null, sector: "gov", basicSalary: null, totalSalary: null, serviceMonths: null },
      phone: input.phone,
      actor: args.actor,
      now,
    });
    await tx
      .update(clients)
      .set({ city: input.city, source: input.source, requestedAmount: input.amount, followKind: input.kind, followState: "new", nextStep: input.nextStep, nextStepDue: due })
      .where(eq(clients.id, client.id));
    if (input.said) await tx.insert(notes).values({ clientId: client.id, kind: "follow", body: input.said, userId: args.actor.userId, createdAt: now });
    await audit(tx, args.actor, "client.follow", "client", client.id, { to: "new", opened: true });
    return { clientId: client.id, fileNo: client.fileNo };
  });
}

const stepSchema = z.object({
  event: z.enum(FOLLOW_EVENTS).nullable(),
  /** What the event is said as, when one was picked. */
  eventSaid: line(200),
  said: line(1000),
  state: z.enum(FOLLOW_OPEN).nullable(),
  nextStep: line(160),
  due: line(10),
});

/**
 * Writes down a follow-up: what happened, where it leaves the request, what comes next and when.
 * A picked event says where the request stands unless the person said otherwise. The first word
 * about a file that was never followed starts its follow-up.
 */
export async function logFollow(db: Db, args: { clientId: number; input: unknown; actor: Actor; now?: Date }): Promise<void> {
  const input = parsed(stepSchema, args.input);
  const now = args.now ?? new Date();
  const body = [input.event ? input.eventSaid : null, input.said].filter(Boolean).join(" ");
  if (!body) throw new DomainError("FOLLOW_EMPTY");
  const due = dueOf(input.due, todayIn(now));
  await db.transaction(async (tx) => {
    const [client] = await tx.select({ id: clients.id, state: clients.followState }).from(clients).where(eq(clients.id, args.clientId));
    if (!client) throw new DomainError("NOT_FOUND", `client ${args.clientId}`);
    if (client.state != null && !isFollowOpen(client.state)) throw new DomainError("FOLLOW_ENDED");
    const state = input.state ?? (input.event ? AFTER_EVENT[input.event].state : isFollowOpen(client.state) ? client.state : "new");
    await tx.update(clients).set({ followState: state, nextStep: input.nextStep, nextStepDue: due, updatedAt: now }).where(eq(clients.id, client.id));
    await tx.insert(notes).values({ clientId: client.id, kind: "follow", body, userId: args.actor.userId, createdAt: now });
    await audit(tx, args.actor, "client.follow", "client", client.id, { from: client.state, to: state, ...(input.event ? { event: input.event } : {}) });
  });
}

/**
 * Closes a request: done, or closed without a result, each with a word that stays on the file.
 * A file with a deal in progress is closed from the deal, where its money is.
 */
export async function closeFollow(db: Db, args: { clientId: number; outcome: FollowEnded; reason: string; actor: Actor; now?: Date }): Promise<void> {
  const reason = args.reason.replace(/\s+/g, " ").trim().slice(0, 500);
  if (reason.length < 3) throw new DomainError("REASON_EMPTY");
  const now = args.now ?? new Date();
  await db.transaction(async (tx) => {
    const [client] = await tx.select({ id: clients.id, state: clients.followState }).from(clients).where(eq(clients.id, args.clientId));
    if (!client) throw new DomainError("NOT_FOUND", `client ${args.clientId}`);
    if (client.state === args.outcome) return;
    if (await openDealOf(tx, client.id)) throw new DomainError("FOLLOW_DEAL");
    await tx.update(clients).set({ followState: args.outcome, nextStep: null, nextStepDue: null, updatedAt: now }).where(eq(clients.id, client.id));
    await tx.insert(notes).values({ clientId: client.id, kind: "status", body: reason, userId: args.actor.userId, createdAt: now });
    await audit(tx, args.actor, "client.follow", "client", client.id, { from: client.state, to: args.outcome });
  });
}

/** Puts a closed request back among those being followed. */
export async function reopenFollow(db: Db, args: { clientId: number; actor: Actor; now?: Date }): Promise<void> {
  const now = args.now ?? new Date();
  await db.transaction(async (tx) => {
    const [client] = await tx.select({ id: clients.id, state: clients.followState }).from(clients).where(eq(clients.id, args.clientId));
    if (!client) throw new DomainError("NOT_FOUND", `client ${args.clientId}`);
    if (client.state == null || isFollowOpen(client.state)) return;
    await tx.update(clients).set({ followState: "new", updatedAt: now }).where(eq(clients.id, client.id));
    await tx.insert(notes).values({ clientId: client.id, kind: "status", body: "أُعيد فتح المعاملة.", userId: args.actor.userId, createdAt: now });
    await audit(tx, args.actor, "client.follow", "client", client.id, { from: client.state, to: "new" });
  });
}

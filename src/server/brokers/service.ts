import "server-only";
import crypto from "node:crypto";
import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { fromBroker } from "@/domain/brokers";
import { FOLLOW_OPEN } from "@/domain/follow";
import { normalizePhone } from "@/domain/shared/phone";
import { foldText } from "@/domain/shared/text";
import { tokenHash } from "../auth/secret";
import type { Db, Tx } from "../db/client";
import { brokers, clients, notes } from "../db/schema";
import type { Actor } from "../shared/actor";
import { audit } from "../shared/audit";
import { DomainError } from "../shared/errors";

/**
 * A broker's link opens their own page without an account, so the token in it is the whole key.
 * It is 192 bits derived from a random seed and the application secret, as a client's link is. The
 * database keeps the seed and the token's hash: the office can show the link again, and a copy of
 * the database opens nothing.
 */
export function brokerToken(secret: string, seed: string): string {
  return crypto.createHmac("sha256", secret).update(`broker-link:${seed}`).digest("base64url").slice(0, 32);
}

const newSeed = (): string => crypto.randomBytes(18).toString("base64url");

const nameSchema = z
  .string()
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .pipe(z.string().min(2).max(80));

function nameOf(value: unknown): string {
  const parsed = nameSchema.safeParse(value);
  if (!parsed.success) throw new DomainError("INVALID_INPUT", "name");
  return parsed.data;
}

/** A mobile as the system keeps one, or null when none was given. */
function phoneOf(value: string | null | undefined): string | null {
  const typed = value?.trim();
  if (!typed) return null;
  const phone = normalizePhone(typed);
  if (!phone) throw new DomainError("BAD_PHONE", typed);
  return phone;
}

/** Two brokers under one name could not be told apart on a request. Names are compared as a search compares them. */
async function nameFree(tx: Tx, name: string, exceptId: number | null): Promise<void> {
  const others = await tx.select({ id: brokers.id, name: brokers.name }).from(brokers);
  if (others.some((other) => other.id !== exceptId && foldText(other.name) === foldText(name))) throw new DomainError("BROKER_KNOWN", name);
}

/** Adds a broker and opens their link. The token is returned once here and can be shown again from the list. */
export async function createBroker(
  db: Db,
  args: { name: unknown; phone?: string | null; actor: Actor; secret: string; now?: Date; /** For a build's made-up brokers only, so their links are the same on every copy. */ seed?: string },
): Promise<{ id: number; token: string }> {
  const name = nameOf(args.name);
  const phone = phoneOf(args.phone);
  const now = args.now ?? new Date();
  return db.transaction(async (tx) => {
    await nameFree(tx, name, null);
    const seed = args.seed ?? newSeed();
    const token = brokerToken(args.secret, seed);
    const [broker] = await tx
      .insert(brokers)
      .values({ name, phone, seed, tokenHash: tokenHash(token), createdBy: args.actor.userId, createdAt: now, updatedAt: now })
      .returning({ id: brokers.id });
    await audit(tx, args.actor, "broker.create", "broker", broker!.id);
    return { id: broker!.id, token };
  });
}

export interface BrokerLine {
  id: number;
  name: string;
  phone: string | null;
  active: boolean;
  /** The link's token, shown again. Null when the stored seed no longer gives it: a new link is needed. */
  token: string | null;
  views: number;
  lastViewAt: Date | null;
  /** Requests of theirs still being followed, and all of them. */
  open: number;
  total: number;
  /** Requests where the last word is theirs. */
  waiting: number;
  /** Files written as coming through them that are not tied to them, by name. */
  loose: { id: number; name: string }[];
}

/** Every broker, the working ones first, then by name. */
export async function listBrokers(db: Db, args: { secret: string }): Promise<BrokerLine[]> {
  const rows = await db.select().from(brokers).orderBy(desc(brokers.active), asc(brokers.name), asc(brokers.id));
  if (!rows.length) return [];
  const theirs = await db
    .select({ id: clients.id, brokerId: clients.brokerId, state: clients.followState })
    .from(clients)
    .where(isNotNull(clients.brokerId));
  const open = theirs.filter((file) => (FOLLOW_OPEN as readonly (string | null)[]).includes(file.state));
  const last = open.length
    ? await db
        .selectDistinctOn([notes.clientId], { clientId: notes.clientId, kind: notes.kind })
        .from(notes)
        .where(
          inArray(
            notes.clientId,
            open.map((file) => file.id),
          ),
        )
        .orderBy(notes.clientId, desc(notes.id))
    : [];
  const spoke = new Set(last.filter((note) => fromBroker(note.kind)).map((note) => note.clientId));
  const untied = await db
    .select({ id: clients.id, name: clients.fullName, source: clients.source })
    .from(clients)
    .where(and(isNull(clients.brokerId), isNotNull(clients.source)))
    .orderBy(asc(clients.id));

  return rows.map((row) => {
    const token = brokerToken(args.secret, row.seed);
    return {
      id: row.id,
      name: row.name,
      phone: row.phone,
      active: row.active,
      token: tokenHash(token) === row.tokenHash ? token : null,
      views: row.views,
      lastViewAt: row.lastViewAt,
      open: open.filter((file) => file.brokerId === row.id).length,
      total: theirs.filter((file) => file.brokerId === row.id).length,
      waiting: open.filter((file) => file.brokerId === row.id && spoke.has(file.id)).length,
      loose: untied.filter((file) => foldText(file.source ?? "") === foldText(row.name)).map(({ id, name }) => ({ id, name })),
    };
  });
}

/** The brokers a request can be written as coming through: the working ones, by name. */
export async function brokerChoices(db: Tx): Promise<{ id: number; name: string }[]> {
  return db.select({ id: brokers.id, name: brokers.name }).from(brokers).where(eq(brokers.active, true)).orderBy(asc(brokers.name), asc(brokers.id));
}

async function brokerById(tx: Tx, brokerId: number) {
  const [broker] = await tx.select().from(brokers).where(eq(brokers.id, brokerId)).for("update");
  if (!broker) throw new DomainError("NOT_FOUND", `broker ${brokerId}`);
  return broker;
}

/**
 * Changes a broker's name or mobile, or stops them, which shuts their link at once and leaves their
 * requests with the office. A new name is written on their requests too, where the old one stood.
 */
export async function updateBroker(
  db: Db,
  args: { brokerId: number; change: { name?: unknown; phone?: string | null; active?: boolean }; actor: Actor; now?: Date },
): Promise<{ changed: string[] }> {
  const now = args.now ?? new Date();
  const name = args.change.name === undefined ? undefined : nameOf(args.change.name);
  const phone = args.change.phone === undefined ? undefined : phoneOf(args.change.phone);
  return db.transaction(async (tx) => {
    const before = await brokerById(tx, args.brokerId);
    const renamed = name !== undefined && name !== before.name;
    const rephoned = phone !== undefined && phone !== before.phone;
    const switched = args.change.active !== undefined && args.change.active !== before.active;
    const changed = [renamed && "name", rephoned && "phone", switched && "active"].filter((field): field is string => !!field);
    if (!changed.length) return { changed };
    if (renamed) await nameFree(tx, name, before.id);
    await tx
      .update(brokers)
      .set({ ...(renamed ? { name } : {}), ...(rephoned ? { phone } : {}), ...(switched ? { active: args.change.active } : {}), updatedAt: now })
      .where(eq(brokers.id, before.id));
    if (renamed) await tx.update(clients).set({ source: name }).where(and(eq(clients.brokerId, before.id), eq(clients.source, before.name)));
    // Whether a broker works is not private, so the log says what it became. A phone is, so it says only that it changed.
    await audit(tx, args.actor, "broker.update", "broker", before.id, { changed, ...(switched ? { active: args.change.active } : {}) });
    return { changed };
  });
}

/** Gives a broker a new link. The old one opens nothing from this moment. */
export async function renewBrokerLink(db: Db, args: { brokerId: number; actor: Actor; secret: string; now?: Date }): Promise<{ token: string }> {
  const now = args.now ?? new Date();
  return db.transaction(async (tx) => {
    const broker = await brokerById(tx, args.brokerId);
    const seed = newSeed();
    const token = brokerToken(args.secret, seed);
    await tx.update(brokers).set({ seed, tokenHash: tokenHash(token), views: 0, lastViewAt: null, updatedAt: now }).where(eq(brokers.id, broker.id));
    await audit(tx, args.actor, "broker.link", "broker", broker.id);
    return { token };
  });
}

/**
 * Ties to a broker the files that were written as coming through them before they had a link, so
 * they find them on their page. Only files that carry the broker's own name and no broker are tied.
 */
export async function tieLooseFiles(db: Db, args: { brokerId: number; actor: Actor }): Promise<{ tied: number }> {
  return db.transaction(async (tx) => {
    const broker = await brokerById(tx, args.brokerId);
    const untied = await tx
      .select({ id: clients.id, source: clients.source })
      .from(clients)
      .where(and(isNull(clients.brokerId), isNotNull(clients.source)))
      .orderBy(asc(clients.id));
    const theirs = untied.filter((file) => foldText(file.source ?? "") === foldText(broker.name));
    for (const file of theirs) {
      await tx.update(clients).set({ brokerId: broker.id, source: broker.name }).where(eq(clients.id, file.id));
      await audit(tx, args.actor, "client.broker", "client", file.id, { to: broker.id });
    }
    return { tied: theirs.length };
  });
}

/**
 * Says which broker follows one request, or that none does. What was written to the broker before
 * stays with the broker it was written to: a request that changes hands starts a new talk.
 */
export async function setRequestBroker(db: Db, args: { clientId: number; brokerId: number | null; actor: Actor }): Promise<void> {
  await db.transaction(async (tx) => {
    const [client] = await tx.select({ id: clients.id, brokerId: clients.brokerId, source: clients.source }).from(clients).where(eq(clients.id, args.clientId)).for("update");
    if (!client) throw new DomainError("NOT_FOUND", `client ${args.clientId}`);
    if (client.brokerId === args.brokerId) return;
    const before = client.brokerId == null ? null : await brokerById(tx, client.brokerId);
    const next = args.brokerId == null ? null : await brokerById(tx, args.brokerId);
    // The name of who brought it follows the broker, in and out, unless a person wrote something else there.
    const named = before == null || client.source === before.name || !client.source;
    await tx
      .update(clients)
      .set({ brokerId: next?.id ?? null, ...(named ? { source: next?.name ?? null } : {}) })
      .where(eq(clients.id, client.id));
    await audit(tx, args.actor, "client.broker", "client", client.id, { from: client.brokerId, to: next?.id ?? null });
  });
}

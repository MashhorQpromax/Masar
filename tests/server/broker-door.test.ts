import bcrypt from "bcryptjs";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BROKER_SESSION_DAYS, INVITE_DAYS } from "@/domain/brokers";
import { hashCost, verifyPassword } from "@/server/auth/password";
import { tokenHash } from "@/server/auth/secret";
import { readSession } from "@/server/auth/sessions";
import { addressBlocked, signInWithPassword, type Origin } from "@/server/auth/signin";
import {
  acceptInvite,
  brokerAccount,
  brokerSeen,
  changeBrokerPassword,
  demoBroker,
  readBrokerSession,
  readInvite,
  signInBroker,
  signOutBroker,
  type BrokerSignIn,
  type InviteAnswer,
} from "@/server/brokers/access";
import { createBroker, inviteBroker, listBrokers, updateBroker } from "@/server/brokers/service";
import type { Connection } from "@/server/db/client";
import { auditLog, brokers, brokerSessions, sessions, users } from "@/server/db/schema";
import { testDb } from "../helpers/db";

const PASSWORD = "a-good-password";
// A low cost keeps the tests quick. The check itself is the same at any cost.
const HASH = bcrypt.hashSync(PASSWORD, 4);
const SECRET = "a-secret-for-tests-only";
// A Wednesday morning in Riyadh.
const start = new Date("2026-12-30T07:00:00Z");
const after = (minutes: number, from: Date = start) => new Date(from.getTime() + minutes * 60_000);
const days = (n: number) => after(n * 24 * 60);
const origin: Origin = { ip: "203.0.113.7", userAgent: "tests" };

let c: Connection;
let office: { userId: number; ip: string };
let seq = 0;

beforeAll(async () => {
  c = await testDb();
  const [manager] = await c.db.insert(users).values({ name: "مدير تجريبي", email: "admin@test.local", role: "admin", passwordHash: HASH }).returning({ id: users.id });
  office = { userId: manager!.id, ip: "10.0.0.7" };
});
afterAll(async () => {
  await c.close();
});
beforeEach(async () => {
  // Each test starts with a clean record of attempts, so one test's failures do not block the next one's address.
  await c.db.delete(auditLog);
});

const mobile = () => `0502${String(++seq).padStart(6, "0")}`;
const stored = (typed: string) => `966${typed.slice(1)}`;

/** A broker the office added a moment ago: an invitation waits, and they have no password. */
async function invited(name: string = `وسيط رقم ${++seq}`, phone: string = mobile()) {
  const made = await createBroker(c.db, { name, phone, actor: office, secret: SECRET, now: start });
  return { id: made.id, name, phone, invite: made.invite };
}
/** A broker who chose their password, which is PASSWORD. */
async function member(name?: string, phone?: string) {
  const one = await invited(name, phone);
  await c.db.update(brokers).set({ passwordHash: HASH, inviteSeed: null, inviteHash: null, inviteExpiresAt: null }).where(eq(brokers.id, one.id));
  return one;
}

const enter = (phone: string, password: string = PASSWORD, now: Date = start, from: Origin = origin) => signInBroker(c.db, { phone, password, origin: from, now });
function session(result: BrokerSignIn | InviteAnswer) {
  if (result.status !== "signed_in") throw new Error(`expected a session, got ${JSON.stringify(result)}`);
  return result.session;
}
const refusal = (result: BrokerSignIn | InviteAnswer) => (result.status === "refused" ? result.refusal : result.status);
const reload = async (id: number) => (await c.db.select().from(brokers).where(eq(brokers.id, id)))[0]!;
const logged = async (action?: string) => (await c.db.select().from(auditLog).orderBy(asc(auditLog.id))).filter((row) => !action || row.action === action);
const sessionsOf = async (id: number) => c.db.select().from(brokerSessions).where(eq(brokerSessions.brokerId, id));
const code = async (run: () => Promise<unknown>) => run().then(() => "ok", (error) => error.code ?? String(error));

describe("an invitation", () => {
  it("says who it is for, and is not used up by being read", async () => {
    const one = await invited("مكتب الدعوة");
    // A messaging app fetches the address to show a preview of it, and may do so more than once.
    for (let i = 0; i < 3; i++) expect(await readInvite(c.db, { token: one.invite, now: after(i) })).toEqual({ id: one.id, name: "مكتب الدعوة", phone: stored(one.phone) });
    expect(await reload(one.id)).toMatchObject({ inviteHash: tokenHash(one.invite), passwordHash: null });
    expect((await logged()).map((row) => row.action)).toEqual(["broker.create"]);
  });

  it("opens for its own token only", async () => {
    const one = await invited();
    const kept = await reload(one.id);
    const wrong = `${one.invite.slice(0, 31)}${one.invite.endsWith("A") ? "B" : "A"}`;
    const otherCase = one.invite.toLowerCase() === one.invite ? one.invite.toUpperCase() : one.invite.toLowerCase();
    const bad = [wrong, otherCase, "", "x", `${one.invite} `, `${one.invite}a`, one.invite.slice(1), tokenHash(one.invite), kept.inviteSeed!, String(one.id), "'; drop table masar.brokers; --", null, undefined, 7];
    for (const token of bad) {
      expect(await readInvite(c.db, { token: token as string, now: start }), JSON.stringify(token)).toBeNull();
      expect(refusal(await acceptInvite(c.db, { token: token as string, password: PASSWORD, origin, now: start })), JSON.stringify(token)).toBe("INVITE_CLOSED");
    }
    expect((await reload(one.id)).passwordHash).toBeNull();
    expect(await readInvite(c.db, { token: one.invite, now: start })).not.toBeNull();
  });

  it("waits a week, and no longer", async () => {
    const one = await invited();
    const week = INVITE_DAYS * 24 * 60;
    expect(await readInvite(c.db, { token: one.invite, now: after(week - 1) })).not.toBeNull();
    expect(await readInvite(c.db, { token: one.invite, now: after(week) })).toBeNull();
    expect(refusal(await acceptInvite(c.db, { token: one.invite, password: PASSWORD, origin, now: after(week) }))).toBe("INVITE_CLOSED");
    expect(await reload(one.id)).toMatchObject({ passwordHash: null, lastLoginAt: null });
    expect(await sessionsOf(one.id)).toEqual([]);
    // The office makes a new one, and that one waits a week from when it was made.
    const again = await inviteBroker(c.db, { brokerId: one.id, actor: office, secret: SECRET, now: after(week) });
    expect(await readInvite(c.db, { token: again.token, now: after(2 * week - 1) })).toMatchObject({ id: one.id });
  });

  it("lets the broker choose a password, which signs them in and is kept as a hash alone", async () => {
    const one = await invited("مكتب يختار كلمته");
    const chosen = "كلمة مرور يعرفها وحده";
    const answer = await acceptInvite(c.db, { token: one.invite, password: chosen, origin, now: after(5) });
    expect(answer).toMatchObject({ status: "signed_in", broker: { id: one.id, name: "مكتب يختار كلمته" } });
    const opened = session(answer);
    expect(opened.expiresAt).toEqual(after(5 + BROKER_SESSION_DAYS * 24 * 60));
    expect(await readBrokerSession(c.db, opened.token, after(6))).toEqual({ id: one.id, name: "مكتب يختار كلمته" });

    const kept = await reload(one.id);
    // Hashed at the cost the office's own passwords are, and the invitation is gone from the row.
    expect(hashCost(kept.passwordHash!)).toBe(12);
    expect(await verifyPassword(chosen, kept.passwordHash!)).toBe(true);
    expect(kept).toMatchObject({ inviteSeed: null, inviteHash: null, inviteExpiresAt: null, failedLogins: 0, lockedUntil: null, lastLoginAt: after(5) });
    expect(JSON.stringify(kept)).not.toContain(chosen);

    // The log says a password was chosen and that the broker came in, as the broker's own doing at the brokers' door.
    const rows = (await logged()).filter((row) => row.action !== "broker.create");
    expect(rows.map((row) => [row.action, row.userId, row.entity, row.entityId, row.details, row.ip])).toEqual([
      ["broker.password", null, "broker", one.id, { via: "invite", door: "broker" }, origin.ip],
      ["login", null, "broker", one.id, { method: "invite", door: "broker" }, origin.ip],
    ]);
    expect(JSON.stringify(rows)).not.toContain(one.invite);
    expect(JSON.stringify(rows)).not.toContain(chosen);

    // They sign in with it from then on.
    expect((await enter(one.phone, chosen, after(10))).status).toBe("signed_in");
  });

  it("works once", async () => {
    const one = await invited();
    session(await acceptInvite(c.db, { token: one.invite, password: PASSWORD, origin, now: start }));
    expect(await readInvite(c.db, { token: one.invite, now: after(1) })).toBeNull();
    expect(refusal(await acceptInvite(c.db, { token: one.invite, password: "another-password-altogether", origin, now: after(1) }))).toBe("INVITE_CLOSED");
    // Whoever tried second changed nothing: the first password is the one that opens.
    expect(refusal(await enter(one.phone, "another-password-altogether", after(2)))).toBe("BAD_CREDENTIALS");
    expect((await enter(one.phone, PASSWORD, after(2))).status).toBe("signed_in");
  });

  it("gives its broker one password when it is taken twice at the same moment", async () => {
    const one = await invited();
    const answers = await Promise.all([
      acceptInvite(c.db, { token: one.invite, password: "the-first-password", origin, now: start }),
      acceptInvite(c.db, { token: one.invite, password: "the-second-password", origin, now: start }),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual(["refused", "signed_in"]);
    expect(answers.map(refusal)).toContain("INVITE_CLOSED");
    expect(await sessionsOf(one.id)).toHaveLength(1);
    const won = answers[0]!.status === "signed_in" ? "the-first-password" : "the-second-password";
    expect(await verifyPassword(won, (await reload(one.id)).passwordHash!)).toBe(true);
  });

  it("refuses a password that is too short or too long, and goes on waiting", async () => {
    const one = await invited();
    for (const [password, problem] of [
      ["", "PASSWORD_SHORT"],
      ["123456789", "PASSWORD_SHORT"],
      ["تسعة حروف", "PASSWORD_SHORT"],
      ["a".repeat(73), "PASSWORD_LONG"],
      // Thirty-seven Arabic letters are seventy-four bytes: more than the hash reads.
      ["س".repeat(37), "PASSWORD_LONG"],
    ] as const) {
      expect(refusal(await acceptInvite(c.db, { token: one.invite, password, origin, now: start })), password).toBe(problem);
    }
    expect(await reload(one.id)).toMatchObject({ passwordHash: null, inviteHash: tokenHash(one.invite) });
    expect(await sessionsOf(one.id)).toEqual([]);
    expect((await logged()).map((row) => row.action)).toEqual(["broker.create"]);
    // Ten characters are enough, whatever they are.
    expect((await acceptInvite(c.db, { token: one.invite, password: "عشرة حروف!", origin, now: start })).status).toBe("signed_in");
  });

  it("is shut for a stopped broker, and open again when they work again", async () => {
    const one = await invited();
    await updateBroker(c.db, { brokerId: one.id, change: { active: false }, actor: office, secret: SECRET, now: start });
    expect(await readInvite(c.db, { token: one.invite, now: start })).toBeNull();
    expect(refusal(await acceptInvite(c.db, { token: one.invite, password: PASSWORD, origin, now: start }))).toBe("INVITE_CLOSED");
    await updateBroker(c.db, { brokerId: one.id, change: { active: true }, actor: office, secret: SECRET, now: start });
    expect((await acceptInvite(c.db, { token: one.invite, password: PASSWORD, origin, now: start })).status).toBe("signed_in");
  });

  it("signs out the devices a password before it had opened", async () => {
    const one = await member();
    const old = session(await enter(one.phone));
    const again = await inviteBroker(c.db, { brokerId: one.id, actor: office, secret: SECRET, now: after(1) });
    expect(await readBrokerSession(c.db, old.token, after(2))).toBeNull();
    // The password they had stopped with it, and the new one is whatever they choose now.
    expect(refusal(await enter(one.phone, PASSWORD, after(2)))).toBe("BAD_CREDENTIALS");
    const fresh = session(await acceptInvite(c.db, { token: again.token, password: "a-newer-password", origin, now: after(3) }));
    expect(await readBrokerSession(c.db, fresh.token, after(4))).toMatchObject({ id: one.id });
    expect(await sessionsOf(one.id)).toHaveLength(1);
    expect(refusal(await enter(one.phone, PASSWORD, after(5)))).toBe("BAD_CREDENTIALS");
    expect((await enter(one.phone, "a-newer-password", after(5))).status).toBe("signed_in");
  });
});

describe("signing in as a broker", () => {
  it("opens a session, and stores only the hash of its token", async () => {
    const one = await member("مكتب الدخول");
    const result = await enter(one.phone);
    expect(result).toMatchObject({ status: "signed_in", broker: { id: one.id, name: "مكتب الدخول" } });
    const { token, expiresAt } = session(result);
    expect(expiresAt).toEqual(days(BROKER_SESSION_DAYS));
    const rows = await sessionsOf(one.id);
    expect(rows).toMatchObject([{ tokenHash: tokenHash(token), ip: origin.ip, userAgent: "tests", expiresAt, createdAt: start }]);
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(await reload(one.id)).toMatchObject({ lastLoginAt: start, failedLogins: 0 });
    expect((await logged("login")).map((row) => [row.userId, row.entity, row.entityId, row.details])).toEqual([[null, "broker", one.id, { method: "password", door: "broker" }]]);
  });

  it("reads the mobile however it is typed", async () => {
    const one = await member(undefined, "0502900001");
    for (const typed of ["0502900001", " 050 290 0001 ", "+966502900001", "00966 50 290 0001", "966502900001", "502900001", "٠٥٠٢٩٠٠٠٠١"]) {
      expect((await enter(typed)).status, typed).toBe("signed_in");
    }
  });

  it("gives one answer for a wrong password, a number nobody has, a stopped broker and one who has not chosen a password", async () => {
    const one = await member();
    const stopped = await member();
    await updateBroker(c.db, { brokerId: stopped.id, change: { active: false }, actor: office, secret: SECRET, now: start });
    const waiting = await invited();
    await c.db.delete(auditLog);

    expect(refusal(await enter(one.phone, "wrong"))).toBe("BAD_CREDENTIALS");
    expect(refusal(await enter("0509999999"))).toBe("BAD_CREDENTIALS");
    expect(refusal(await enter(stopped.phone))).toBe("BAD_CREDENTIALS");
    expect(refusal(await enter(waiting.phone))).toBe("BAD_CREDENTIALS");
    // An invited broker has no password, so none opens: not an empty one, and not the invitation typed as one.
    expect(refusal(await enter(waiting.phone, ""))).toBe("BAD_CREDENTIALS");
    expect(refusal(await enter(waiting.phone, waiting.invite))).toBe("BAD_CREDENTIALS");
    expect(refusal(await enter("", ""))).toBe("BAD_CREDENTIALS");
    expect(refusal(await enter("not a number"))).toBe("BAD_CREDENTIALS");

    expect((await reload(one.id)).failedLogins).toBe(1);
    for (const id of [stopped.id, waiting.id]) expect(await sessionsOf(id)).toEqual([]);
    const failed = await logged("login_failed");
    expect(failed.map((row) => [row.entityId, row.details])).toEqual([
      [one.id, { method: "password", door: "broker" }],
      [null, { door: "broker" }],
      [stopped.id, { method: "password", inactive: true, door: "broker" }],
      [waiting.id, { method: "password", unset: true, door: "broker" }],
      [waiting.id, { method: "password", unset: true, door: "broker" }],
      [waiting.id, { method: "password", unset: true, door: "broker" }],
      [null, { door: "broker" }],
      [null, { door: "broker" }],
    ]);
    // Nothing typed at the door is kept: not a password, and not the number of someone who has no account.
    const kept = JSON.stringify(failed);
    for (const typed of [PASSWORD, "wrong", "0509999999", "966509999999", "not a number", waiting.invite]) expect(kept, typed).not.toContain(typed);
    expect(failed.every((row) => row.userId == null && row.ip === origin.ip)).toBe(true);
  });

  it("locks the account for fifteen minutes after five wrong passwords", async () => {
    const one = await member();
    for (let i = 0; i < 4; i++) expect(refusal(await enter(one.phone, "wrong"))).toBe("BAD_CREDENTIALS");
    expect((await enter(one.phone)).status).toBe("signed_in");
    expect((await reload(one.id)).failedLogins).toBe(0);

    for (let i = 0; i < 5; i++) expect(refusal(await enter(one.phone, "wrong", after(1)))).toBe("BAD_CREDENTIALS");
    expect((await reload(one.id)).lockedUntil).toEqual(after(16));
    expect(refusal(await enter(one.phone, PASSWORD, after(2)))).toBe("LOCKED");
    expect(refusal(await enter(one.phone, PASSWORD, after(15.9)))).toBe("LOCKED");
    // The office reads that they are locked, and for how much longer nothing needs doing.
    expect((await listBrokers(c.db, { secret: SECRET, now: after(2) })).find((line) => line.id === one.id)).toMatchObject({ access: "locked" });
    expect((await enter(one.phone, PASSWORD, after(16.1))).status).toBe("signed_in");
    expect(await reload(one.id)).toMatchObject({ failedLogins: 0, lockedUntil: null });
  });

  it("counts two wrong attempts that arrive together as two", async () => {
    const one = await member();
    await Promise.all([enter(one.phone, "wrong"), enter(one.phone, "wrong"), enter(one.phone, "wrong")]);
    expect((await reload(one.id)).failedLogins).toBe(3);
  });

  it("is unlocked by a new invitation from the office", async () => {
    const one = await member();
    for (let i = 0; i < 5; i++) await enter(one.phone, "wrong");
    expect(refusal(await enter(one.phone, PASSWORD, after(1)))).toBe("LOCKED");
    const again = await inviteBroker(c.db, { brokerId: one.id, actor: office, secret: SECRET, now: after(2) });
    expect((await acceptInvite(c.db, { token: again.token, password: "a-newer-password", origin, now: after(3) })).status).toBe("signed_in");
    expect((await enter(one.phone, "a-newer-password", after(4))).status).toBe("signed_in");
  });

  it("is closed to an address after twenty failures there, at this door or at the office's", async () => {
    const one = await member();
    const attacker: Origin = { ip: "198.51.100.9", userAgent: "tests" };
    // Ten guesses at the brokers' door and ten at the office's, from one address.
    for (let i = 0; i < 10; i++) await enter(`05088${String(i).padStart(5, "0")}`, "x", start, attacker);
    for (let i = 0; i < 10; i++) await signInWithPassword(c.db, { email: `guess${i}@test.local`, password: "x", remember: false, origin: attacker, now: start });
    expect(await addressBlocked(c.db, attacker.ip, after(1))).toBe(true);
    expect(refusal(await enter(one.phone, PASSWORD, after(1), attacker))).toBe("TOO_MANY");
    const staff = await signInWithPassword(c.db, { email: "admin@test.local", password: PASSWORD, remember: false, origin: attacker, now: after(1) });
    expect(staff).toEqual({ status: "refused", refusal: "TOO_MANY" });
    // Nothing more is written for a closed address, so it cannot keep itself closed by trying.
    expect(await logged("login_failed")).toHaveLength(20);
    // The same broker from their own address is not affected, and the block lifts by itself.
    expect((await enter(one.phone, PASSWORD, after(1))).status).toBe("signed_in");
    expect((await enter(one.phone, PASSWORD, after(16), attacker)).status).toBe("signed_in");
  });
});

describe("a broker's session", () => {
  it("lasts thirty days", async () => {
    const one = await member();
    const { token } = session(await enter(one.phone));
    const month = BROKER_SESSION_DAYS * 24 * 60;
    expect(await readBrokerSession(c.db, token, after(month - 1))).toEqual({ id: one.id, name: one.name });
    expect(await readBrokerSession(c.db, token, after(month))).toBeNull();
    expect(await readBrokerSession(c.db, token, after(month + 1))).toBeNull();
  });

  it("opens for its own token only", async () => {
    const one = await member();
    const { token } = session(await enter(one.phone));
    for (const bad of [null, undefined, "", "x", token.slice(0, -1), `${token}x`, tokenHash(token), "a".repeat(43), "'; drop table masar.broker_sessions; --"]) {
      expect(await readBrokerSession(c.db, bad, after(1)), JSON.stringify(bad)).toBeNull();
    }
    expect(await readBrokerSession(c.db, token, after(1))).not.toBeNull();
  });

  it("opens nothing of the office, and the office's opens nothing of a broker's", async () => {
    const one = await member();
    const mine = session(await enter(one.phone));
    const staff = await signInWithPassword(c.db, { email: "admin@test.local", password: PASSWORD, remember: false, origin, now: start });
    if (staff.status !== "signed_in") throw new Error("the manager could not sign in");
    // Each door keeps its sessions in a table of its own, so a cookie carried to the other door finds nothing.
    expect(await readSession(c.db, mine.token, after(1))).toBeNull();
    expect(await readBrokerSession(c.db, staff.session.token, after(1))).toBeNull();
    expect(await readSession(c.db, staff.session.token, after(1))).not.toBeNull();
    expect(await c.db.select().from(sessions).where(eq(sessions.tokenHash, tokenHash(mine.token)))).toEqual([]);
  });

  it("ends on sign-out, which the log keeps, and leaves the broker's other devices in", async () => {
    const one = await member();
    const first = session(await enter(one.phone));
    const second = session(await enter(one.phone));
    await c.db.delete(auditLog);
    await signOutBroker(c.db, { token: first.token, origin, now: after(1) });
    expect(await readBrokerSession(c.db, first.token, after(2))).toBeNull();
    expect(await readBrokerSession(c.db, second.token, after(2))).not.toBeNull();
    expect((await logged()).map((row) => [row.action, row.userId, row.entity, row.entityId, row.details])).toEqual([["logout", null, "broker", one.id, { door: "broker" }]]);
    // Signing out twice, or with nothing, writes nothing.
    await signOutBroker(c.db, { token: first.token, origin, now: after(3) });
    for (const none of [null, undefined, "", "x"]) await signOutBroker(c.db, { token: none, origin, now: after(3) });
    expect(await logged()).toHaveLength(1);
  });

  it("ends at once for a broker the office stopped, and their password opens again only when they work again", async () => {
    const one = await member();
    const { token } = session(await enter(one.phone));
    await updateBroker(c.db, { brokerId: one.id, change: { active: false }, actor: office, secret: SECRET, now: after(1) });
    expect(await readBrokerSession(c.db, token, after(1))).toBeNull();
    expect(await sessionsOf(one.id)).toEqual([]);
    expect(refusal(await enter(one.phone, PASSWORD, after(2)))).toBe("BAD_CREDENTIALS");
    // A wrong try at a stopped account locks nothing: it is not there to be locked.
    expect((await reload(one.id)).failedLogins).toBe(0);

    await updateBroker(c.db, { brokerId: one.id, change: { active: true }, actor: office, secret: SECRET, now: after(3) });
    // The session they had does not come back. They sign in again, with the password they had.
    expect(await readBrokerSession(c.db, token, after(3))).toBeNull();
    expect((await enter(one.phone, PASSWORD, after(4))).status).toBe("signed_in");
  });

  it("does not outlive a stopped broker even if its row were still there", async () => {
    const one = await member();
    const { token } = session(await enter(one.phone));
    await c.db.update(brokers).set({ active: false }).where(eq(brokers.id, one.id));
    expect(await sessionsOf(one.id)).toHaveLength(1);
    expect(await readBrokerSession(c.db, token, after(1))).toBeNull();
  });

  it("ends when the broker's mobile changes, and the old number signs in no more", async () => {
    const one = await member(undefined, "0502900011");
    const { token } = session(await enter(one.phone));
    await updateBroker(c.db, { brokerId: one.id, change: { phone: "0502900012" }, actor: office, secret: SECRET, now: after(1) });
    expect(await readBrokerSession(c.db, token, after(2))).toBeNull();
    for (const phone of ["0502900011", "0502900012"]) expect(refusal(await enter(phone, PASSWORD, after(2))), phone).toBe("BAD_CREDENTIALS");
    // The new invitation, sent to the new number, is the way back in.
    const shown = (await listBrokers(c.db, { secret: SECRET, now: after(2) })).find((line) => line.id === one.id)!;
    expect((await acceptInvite(c.db, { token: shown.invite!.token, password: "a-newer-password", origin, now: after(3) })).status).toBe("signed_in");
    expect((await enter("0502900012", "a-newer-password", after(4))).status).toBe("signed_in");
    expect(refusal(await enter("0502900011", "a-newer-password", after(4)))).toBe("BAD_CREDENTIALS");
  });

  it("is cleared from the table once expired, when a broker next signs in", async () => {
    const one = await member();
    const other = await member();
    const old = session(await enter(one.phone));
    session(await enter(other.phone, PASSWORD, days(BROKER_SESSION_DAYS + 1)));
    expect(await sessionsOf(one.id)).toEqual([]);
    expect(await c.db.select().from(brokerSessions).where(eq(brokerSessions.tokenHash, tokenHash(old.token)))).toEqual([]);
    expect(await sessionsOf(other.id)).toHaveLength(1);
  });
});

describe("a broker's own password", () => {
  it("is changed by the broker who types the one they have, which signs out their other devices", async () => {
    const one = await member("مكتب يغيّر كلمته");
    const self = { id: one.id, name: one.name };
    const here = session(await enter(one.phone));
    const elsewhere = session(await enter(one.phone));
    await c.db.delete(auditLog);

    await changeBrokerPassword(c.db, { broker: self, current: PASSWORD, next: "a-newer-password", sessionToken: here.token, origin, now: after(1) });
    expect(await readBrokerSession(c.db, here.token, after(2))).toMatchObject({ id: one.id });
    expect(await readBrokerSession(c.db, elsewhere.token, after(2))).toBeNull();
    const kept = await reload(one.id);
    expect(hashCost(kept.passwordHash!)).toBe(12);
    expect(kept).toMatchObject({ failedLogins: 0, updatedAt: after(1) });
    expect((await logged()).map((row) => [row.action, row.userId, row.entity, row.entityId, row.details])).toEqual([["broker.password", null, "broker", one.id, { via: "change", door: "broker" }]]);
    expect(JSON.stringify(await logged())).not.toContain("a-newer-password");

    expect(refusal(await enter(one.phone, PASSWORD, after(3)))).toBe("BAD_CREDENTIALS");
    expect((await enter(one.phone, "a-newer-password", after(3))).status).toBe("signed_in");
  });

  it("is not changed without the one they have, and a wrong one counts as it does at the door", async () => {
    const one = await member();
    const self = { id: one.id, name: one.name };
    const here = session(await enter(one.phone));
    const change = (current: string, next: string, now: Date = after(1)) => changeBrokerPassword(c.db, { broker: self, current, next, sessionToken: here.token, origin, now });

    // What is wrong with the new one is said first, and costs the account nothing.
    expect(await code(() => change("wrong", "short"))).toBe("PASSWORD_SHORT");
    expect(await code(() => change(PASSWORD, "a".repeat(73)))).toBe("PASSWORD_LONG");
    expect((await reload(one.id)).failedLogins).toBe(0);

    for (let i = 0; i < 4; i++) expect(await code(() => change("wrong", "a-newer-password"))).toBe("WRONG_PASSWORD");
    expect((await reload(one.id)).failedLogins).toBe(4);
    expect((await logged("login_failed")).at(-1)).toMatchObject({ entity: "broker", entityId: one.id, details: { method: "password_change", door: "broker" } });
    expect(await code(() => change("wrong", "a-newer-password"))).toBe("WRONG_PASSWORD");
    // The fifth locks the account: the right password changes nothing until the lock lifts.
    expect((await reload(one.id)).lockedUntil).toEqual(after(16));
    expect(await code(() => change(PASSWORD, "a-newer-password", after(2)))).toBe("LOCKED");
    expect(await verifyPassword(PASSWORD, (await reload(one.id)).passwordHash!)).toBe(true);
    expect(await code(() => change(PASSWORD, "a-newer-password", after(17)))).toBe("ok");
  });

  it("cannot be set for a broker who was stopped, or who has none yet", async () => {
    const stopped = await member();
    await c.db.update(brokers).set({ active: false }).where(eq(brokers.id, stopped.id));
    const waiting = await invited();
    for (const one of [stopped, waiting]) {
      expect(await code(() => changeBrokerPassword(c.db, { broker: { id: one.id, name: one.name }, current: PASSWORD, next: "a-newer-password", sessionToken: null, origin, now: start }))).toBe("NOT_FOUND");
    }
    expect(await code(() => changeBrokerPassword(c.db, { broker: { id: 9999, name: "لا أحد" }, current: PASSWORD, next: "a-newer-password", sessionToken: null, origin, now: start }))).toBe("NOT_FOUND");
    expect((await reload(waiting.id)).passwordHash).toBeNull();
  });

  it("ends every session when it is changed from none of them", async () => {
    const one = await member();
    const first = session(await enter(one.phone));
    await changeBrokerPassword(c.db, { broker: { id: one.id, name: one.name }, current: PASSWORD, next: "a-newer-password", sessionToken: "not-a-session-of-theirs-at-all", origin, now: after(1) });
    expect(await readBrokerSession(c.db, first.token, after(2))).toBeNull();
    expect(await sessionsOf(one.id)).toEqual([]);
  });
});

describe("what a broker's account shows of them", () => {
  it("is the mobile they sign in with, and when they last opened their list", async () => {
    const one = await member(undefined, "0502900021");
    const self = { id: one.id, name: one.name };
    expect(await brokerAccount(c.db, self)).toEqual({ phone: "966502900021" });
    expect(await brokerAccount(c.db, { id: 9999, name: "لا أحد" })).toBeNull();
    expect((await reload(one.id)).lastSeenAt).toBeNull();
    await brokerSeen(c.db, self, after(7));
    expect((await reload(one.id)).lastSeenAt).toEqual(after(7));
    expect((await listBrokers(c.db, { secret: SECRET, now: after(8) })).find((line) => line.id === one.id)).toMatchObject({ access: "in", lastSeenAt: after(7) });
  });
});

describe("a build without a database", () => {
  it("has its first working broker stand in, since nobody signs in there", async () => {
    const fresh = await testDb();
    try {
      expect(await demoBroker(fresh.db)).toBeNull();
      const add = async (name: string) => (await createBroker(fresh.db, { name, phone: mobile(), actor: { userId: null, ip: null }, secret: SECRET, now: start })).id;
      const first = await add("الأول");
      const second = await add("الثاني");
      expect(await demoBroker(fresh.db)).toEqual({ id: first, name: "الأول" });
      await updateBroker(fresh.db, { brokerId: first, change: { active: false }, actor: { userId: null, ip: null }, secret: SECRET, now: start });
      expect(await demoBroker(fresh.db)).toEqual({ id: second, name: "الثاني" });
    } finally {
      await fresh.close();
    }
  });
});

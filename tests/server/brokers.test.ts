import { and, asc, desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROKER_DAILY, INVITE_DAYS, INVITE_TOKEN, invitePath } from "@/domain/brokers";
import { FILE_MAX_BYTES, INBOX_PAPER, TRAY_MAX_FILES } from "@/domain/documents";
import { tokenHash } from "@/server/auth/secret";
import { readInvite } from "@/server/brokers/access";
import { brokerFile, brokerRequest, brokerRequests, brokerSay, brokerSubmit, type BrokerSelf } from "@/server/brokers/portal";
import { brokerChoices, createBroker, inviteBroker, inviteToken, listBrokers, setRequestBroker, tieLooseFiles, updateBroker } from "@/server/brokers/service";
import type { Connection } from "@/server/db/client";
import { auditLog, brokers, brokerSessions, clients, documentFiles, documents, fileBlobs, notes, users } from "@/server/db/schema";
import { closeFollow, getFollow, listAskedAgain, listFollow, logFollow, openRequest, reopenFollow } from "@/server/follow/service";
import { testDb } from "../helpers/db";

let c: Connection;
// A Wednesday morning in Riyadh.
const now = new Date("2026-12-30T07:00:00Z");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const days = (n: number) => later(n * 24 * 60);
const SECRET = "a-secret-for-tests-only";
let office: { userId: number; ip: string };
const system = { userId: null, ip: "10.0.0.7" };

beforeAll(async () => {
  c = await testDb();
  const [manager] = await c.db.insert(users).values({ name: "عبدالله", email: "admin@test.local", role: "admin", passwordHash: "x" }).returning({ id: users.id });
  office = { userId: manager!.id, ip: "10.0.0.7" };
});
afterAll(async () => {
  await c.close();
});

const code = async (run: () => Promise<unknown>) => run().then(() => "ok", (error) => error.code ?? String(error));
const row = async (id: number) => (await c.db.select().from(clients).where(eq(clients.id, id)))[0]!;
const brokerRow = async (id: number) => (await c.db.select().from(brokers).where(eq(brokers.id, id)))[0]!;
const said = async (id: number) => (await c.db.select().from(notes).where(eq(notes.clientId, id)).orderBy(asc(notes.id))).map((note) => `${note.kind}: ${note.body}`);
const lastAudit = async () => (await c.db.select().from(auditLog).orderBy(desc(auditLog.id)).limit(1))[0]!;
const audits = async () => (await c.db.select({ id: auditLog.id }).from(auditLog)).length;
const request = (over: Record<string, unknown> = {}) => ({ name: "خالد", phone: null, city: null, kind: null, amount: null, source: null, said: null, nextStep: null, due: null, ...over });
const step = (over: Record<string, unknown> = {}) => ({ event: null, eventSaid: null, said: null, toBroker: null, state: null, nextStep: null, due: null, ...over });
const sent = (over: Record<string, unknown> = {}) => ({ name: "عميل الوسيط", phone: null, city: null, kind: null, amount: null, said: "يطلب تمويلاً عقارياً.", ...over });
const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.4\n${text}\n%%EOF\n`);

let numbers = 0;
/** A mobile no other broker of these tests has. */
const mobile = () => `0501${String(++numbers).padStart(6, "0")}`;

/** A broker of the office, as the pages hold one once they are signed in, with the invitation that was made for them. */
async function broker(name: string, phone: string = mobile()): Promise<BrokerSelf & { invite: string }> {
  const made = await createBroker(c.db, { name, phone, actor: office, secret: SECRET, now });
  return { id: made.id, name, invite: made.invite };
}
/** As a broker is once they chose a password. The hash is of nothing anyone knows: these tests never sign in. */
const joined = (id: number) => c.db.update(brokers).set({ passwordHash: "$2b$04$not-a-real-hash-for-these-tests-only.......................", inviteSeed: null, inviteHash: null, inviteExpiresAt: null }).where(eq(brokers.id, id));
const line = async (id: number, at: Date = now, secret: string = SECRET) => (await listBrokers(c.db, { secret, now: at })).find((one) => one.id === id)!;

describe("a broker's account, as the office keeps it", () => {
  it("starts with an invitation, of which only the seed and the hash are kept", async () => {
    const made = await createBroker(c.db, { name: "  أبو   فهد ", phone: "050 000 0041", actor: office, secret: SECRET, now });
    expect(made.invite).toMatch(INVITE_TOKEN);
    const kept = await brokerRow(made.id);
    expect(kept).toMatchObject({
      name: "أبو فهد",
      phone: "966500000041",
      active: true,
      // Nobody of the office sets a password: the broker has none until they choose one.
      passwordHash: null,
      inviteHash: tokenHash(made.invite),
      inviteExpiresAt: days(INVITE_DAYS),
      failedLogins: 0,
      lockedUntil: null,
      lastLoginAt: null,
      lastSeenAt: null,
      createdBy: office.userId,
    });
    // The token is in the message alone: the row holds what it is worked out from, never the token.
    expect(JSON.stringify(kept)).not.toContain(made.invite);
    expect(inviteToken(SECRET, kept.inviteSeed!)).toBe(made.invite);
    // The same seed under another secret is another invitation: a copy of the database opens nothing.
    expect(inviteToken("another-secret-altogether", kept.inviteSeed!)).not.toBe(made.invite);
    expect(invitePath(made.invite)).toBe(`/b/start/${made.invite}`);
    expect(await lastAudit()).toMatchObject({ action: "broker.create", entity: "broker", entityId: made.id, userId: office.userId, ip: "10.0.0.7" });
    // The log names the broker by number, and holds neither the invitation nor the mobile.
    expect(JSON.stringify(await lastAudit())).not.toContain(made.invite);
    expect(JSON.stringify(await lastAudit())).not.toContain("966500000041");
  });

  it("gives every broker an invitation of their own", async () => {
    const tokens = new Set<string>();
    for (const name of ["مكتب الأول", "مكتب الثاني", "مكتب الثالث"]) tokens.add((await broker(name)).invite);
    expect(tokens.size).toBe(3);
  });

  it("is refused without a name or a mobile, or with a name or a mobile another broker carries", async () => {
    const count = async () => (await c.db.select({ id: brokers.id }).from(brokers)).length;
    const before = await count();
    // With no mobile named, a new one is used. A mobile named as nothing is nothing.
    const add = (name: unknown, ...phone: [string | null | undefined] | []) => createBroker(c.db, { name, phone: phone.length ? phone[0] : mobile(), actor: office, secret: SECRET, now });
    expect(await code(() => add(" "))).toBe("INVALID_INPUT");
    expect(await code(() => add("س"))).toBe("INVALID_INPUT");
    expect(await code(() => add("س".repeat(81)))).toBe("INVALID_INPUT");
    expect(await code(() => add(null))).toBe("INVALID_INPUT");
    // The mobile is what a broker signs in with, so there is no broker without one.
    for (const phone of ["123", "", "   ", null, undefined]) expect(await code(() => add("وسيط برقم خاطئ", phone)), JSON.stringify(phone)).toBe("BAD_PHONE");
    // Two brokers under one name could not be told apart on a request, however the name is typed.
    expect(await code(() => add("ابو فهد"))).toBe("BROKER_KNOWN");
    expect(await code(() => add("أبو  فهد"))).toBe("BROKER_KNOWN");
    // And two under one mobile could not be told apart at the door, however the number is typed.
    for (const phone of ["0500000041", "+966 50 000 0041", "٠٥٠٠٠٠٠٠٤١", "500000041"]) expect(await code(() => add("وسيط بجوال غيره", phone)), phone).toBe("PHONE_TAKEN");
    expect(await count()).toBe(before);
  });

  it("is read by the office as invited, in, locked, lapsed or stopped", async () => {
    const mine = await broker("وسيط الأحوال");
    expect(await line(mine.id)).toMatchObject({ access: "invited", active: true, invite: { token: mine.invite, expiresAt: days(INVITE_DAYS) }, lastSeenAt: null });
    // A minute before the week is out it still waits. At the week it ran out, and is shown no more.
    expect(await line(mine.id, later(INVITE_DAYS * 24 * 60 - 1))).toMatchObject({ access: "invited" });
    expect(await line(mine.id, days(INVITE_DAYS))).toMatchObject({ access: "lapsed", invite: null });

    await joined(mine.id);
    expect(await line(mine.id)).toMatchObject({ access: "in", invite: null });
    await c.db.update(brokers).set({ lockedUntil: later(15) }).where(eq(brokers.id, mine.id));
    expect(await line(mine.id, later(14))).toMatchObject({ access: "locked", invite: null });
    expect(await line(mine.id, later(15))).toMatchObject({ access: "in" });

    await updateBroker(c.db, { brokerId: mine.id, change: { active: false }, actor: office, secret: SECRET, now });
    // Stopped is said before anything else about them.
    expect(await line(mine.id, later(14))).toMatchObject({ access: "stopped", active: false, invite: null });
  });

  it("shows a waiting invitation again, while the secret it was made under stands", async () => {
    const mine = await broker("وسيط تُعرض دعوته");
    expect((await line(mine.id)).invite).toEqual({ token: mine.invite, expiresAt: days(INVITE_DAYS) });
    // Under another secret the stored seed no longer gives the invitation: none is shown, and it reads as one that ran out.
    expect(await line(mine.id, now, "another-secret-altogether")).toMatchObject({ access: "lapsed", invite: null });
    // An invitation is never shown for one who has a password, even if a row still carried one.
    await c.db.update(brokers).set({ passwordHash: "x" }).where(eq(brokers.id, mine.id));
    expect(await line(mine.id)).toMatchObject({ access: "in", invite: null });
  });

  it("is stopped at once, which signs the broker out, and works again with what they had", async () => {
    const mine = await broker("وسيط موقوف");
    await joined(mine.id);
    const hash = (await brokerRow(mine.id)).passwordHash;
    await c.db.insert(brokerSessions).values([
      { tokenHash: tokenHash("a-session-of-the-stopped-broker"), brokerId: mine.id, expiresAt: days(30) },
      { tokenHash: tokenHash("another-device-of-the-same-broker"), brokerId: mine.id, expiresAt: days(30) },
    ]);
    const sessionsOf = async (id: number) => (await c.db.select().from(brokerSessions).where(eq(brokerSessions.brokerId, id))).length;
    const before = await audits();
    expect(await updateBroker(c.db, { brokerId: mine.id, change: { active: false }, actor: office, secret: SECRET, now })).toEqual({ changed: ["active"] });
    expect(await sessionsOf(mine.id)).toBe(0);
    expect(await brokerRow(mine.id)).toMatchObject({ active: false, passwordHash: hash });
    expect(await lastAudit()).toMatchObject({ action: "broker.update", entity: "broker", entityId: mine.id, details: { changed: ["active"], active: false } });
    await updateBroker(c.db, { brokerId: mine.id, change: { active: true }, actor: office, secret: SECRET, now });
    // The password they chose is theirs again. Nothing signed them back in: they sign in themselves.
    expect(await brokerRow(mine.id)).toMatchObject({ active: true, passwordHash: hash });
    expect(await sessionsOf(mine.id)).toBe(0);
    expect(await line(mine.id)).toMatchObject({ access: "in" });
    expect(await audits()).toBe(before + 2);
  });

  it("keeps a stopped broker's invitation shut until they work again", async () => {
    const mine = await broker("وسيط أوقف قبل أن يدخل");
    await updateBroker(c.db, { brokerId: mine.id, change: { active: false }, actor: office, secret: SECRET, now });
    expect(await readInvite(c.db, { token: mine.invite, now })).toBeNull();
    await updateBroker(c.db, { brokerId: mine.id, change: { active: true }, actor: office, secret: SECRET, now });
    expect(await readInvite(c.db, { token: mine.invite, now })).toMatchObject({ id: mine.id });
  });

  it("is started over by a new invitation: the old one dies, and so do a password and the sessions it opened", async () => {
    const mine = await broker("وسيط الدعوة الجديدة");
    // Not yet in: a new invitation takes the place of the one that waited.
    const second = await inviteBroker(c.db, { brokerId: mine.id, actor: office, secret: SECRET, now: later(1) });
    expect(second.token).toMatch(INVITE_TOKEN);
    expect(second.token).not.toBe(mine.invite);
    expect(await readInvite(c.db, { token: mine.invite, now: later(1) })).toBeNull();
    expect(await readInvite(c.db, { token: second.token, now: later(1) })).toEqual({ id: mine.id, name: "وسيط الدعوة الجديدة", phone: (await brokerRow(mine.id)).phone });
    expect(await brokerRow(mine.id)).toMatchObject({ inviteHash: tokenHash(second.token), inviteExpiresAt: new Date(later(1).getTime() + INVITE_DAYS * 86_400_000), passwordHash: null });
    expect(await lastAudit()).toMatchObject({ action: "broker.invite", entity: "broker", entityId: mine.id, userId: office.userId, details: { reset: false } });
    expect(JSON.stringify(await lastAudit())).not.toContain(second.token);

    // Signed up, locked after wrong passwords, and on two devices: a new invitation ends all of it.
    await joined(mine.id);
    await c.db.update(brokers).set({ failedLogins: 3, lockedUntil: later(15) }).where(eq(brokers.id, mine.id));
    await c.db.insert(brokerSessions).values({ tokenHash: tokenHash("a-session-before-the-new-invitation"), brokerId: mine.id, expiresAt: days(30) });
    const third = await inviteBroker(c.db, { brokerId: mine.id, actor: office, secret: SECRET, now: later(2) });
    expect(await brokerRow(mine.id)).toMatchObject({ passwordHash: null, failedLogins: 0, lockedUntil: null, inviteHash: tokenHash(third.token) });
    expect(await c.db.select().from(brokerSessions).where(eq(brokerSessions.brokerId, mine.id))).toEqual([]);
    expect(await line(mine.id, later(2))).toMatchObject({ access: "invited", invite: { token: third.token } });
    // The log says a password stopped with it.
    expect(await lastAudit()).toMatchObject({ action: "broker.invite", entityId: mine.id, details: { reset: true } });
    expect(await code(() => inviteBroker(c.db, { brokerId: 9999, actor: office, secret: SECRET }))).toBe("NOT_FOUND");
  });
});

describe("what a broker reaches from their account", () => {
  let a: BrokerSelf;
  let b: BrokerSelf;
  const mine: Record<string, number> = {};
  let theirs: number;
  let officeOwn: number;

  beforeAll(async () => {
    a = await broker("وسيط ألف");
    b = await broker("وسيط باء");
    mine.first = (await openRequest(c.db, { input: request({ name: "سعد", phone: "0500000051", city: "جدة", kind: "mortgage", amount: 900_000, said: "العميل متعثر لدى جهة تمويل.", nextStep: "طلب تقرير سمة", due: "2026-12-31" }), actor: office, now, brokerId: a.id })).clientId;
    mine.second = (await brokerSubmit(c.db, { broker: a, input: sent({ name: "نورة", phone: "0500000052", said: "تطلب تمويلاً شخصياً." }), ip: "198.51.100.4", now: later(1) })).clientId;
    theirs = (await brokerSubmit(c.db, { broker: b, input: sent({ name: "عميل باء", phone: "0500000053", said: "كلام باء عن عميله." }), now: later(2) })).clientId;
    officeOwn = (await openRequest(c.db, { input: request({ name: "عميل المكتب", phone: "0500000054", said: "جاء من المكتب مباشرة." }), actor: office, now })).clientId;
  });

  it("lists their own requests and no one else's", async () => {
    const rows = await brokerRequests(c.db, a);
    expect(rows.map((found) => found.id).sort()).toEqual([mine.first, mine.second].sort());
    expect((await brokerRequests(c.db, b)).map((found) => found.id)).toEqual([theirs]);
    const none = await broker("وسيط بلا معاملات");
    expect(await brokerRequests(c.db, none)).toEqual([]);
  });

  it("shows a request by what the broker asked and where it stands, and nothing the office keeps for itself", async () => {
    const found = (await brokerRequests(c.db, a)).find((one) => one.id === mine.first)!;
    expect(found).toMatchObject({ name: "سعد", kind: "mortgage", amount: 900_000, city: "جدة", standing: "received", word: null });
    // The fields a broker's page is given, and no others: no number, no file number, no next step, no one's name.
    expect(Object.keys(found).sort()).toEqual(["amount", "city", "id", "kind", "name", "standing", "touchedAt", "word"]);
    const card = (await brokerRequest(c.db, a, mine.first!))!;
    expect(Object.keys(card).sort()).toEqual(["amount", "city", "id", "kind", "name", "standing", "thread", "touchedAt", "word"]);
    const seen = JSON.stringify([found, card]);
    for (const hidden of ["966500000051", "0500000051", (await row(mine.first!)).fileNo, "طلب تقرير سمة", "متعثر", "2026-12-31", "عبدالله"]) expect(seen, hidden).not.toContain(hidden);
  });

  it("opens no request of another broker, of the office, or that does not exist", async () => {
    expect(await brokerRequest(c.db, a, theirs)).toBeNull();
    expect(await brokerRequest(c.db, a, officeOwn)).toBeNull();
    expect(await brokerRequest(c.db, a, 9999)).toBeNull();
    expect(await brokerRequest(c.db, b, mine.first!)).toBeNull();
    expect(await brokerRequest(c.db, b, theirs)).not.toBeNull();
  });

  it("writes and sends files only on their own requests", async () => {
    const before = { lines: (await c.db.select({ id: notes.id }).from(notes)).length, files: (await c.db.select({ id: documentFiles.id }).from(documentFiles)).length, audits: await audits() };
    for (const clientId of [theirs, officeOwn, 9999]) {
      expect(await code(() => brokerSay(c.db, { broker: a, clientId, text: "أين وصلت؟", now })), String(clientId)).toBe("NOT_FOUND");
      expect(await code(() => brokerFile(c.db, { broker: a, clientId, file: { name: "x.pdf", bytes: pdf("ليس لي") }, now })), String(clientId)).toBe("NOT_FOUND");
    }
    expect((await c.db.select({ id: notes.id }).from(notes)).length).toBe(before.lines);
    expect((await c.db.select({ id: documentFiles.id }).from(documentFiles)).length).toBe(before.files);
    expect(await audits()).toBe(before.audits);
    for (const clientId of [theirs, officeOwn]) expect((await row(clientId)).updatedAt.getTime(), String(clientId)).toBeLessThanOrEqual(later(2).getTime());
  });

  it("reads the words written to them and their own, and never what the office writes for itself", async () => {
    const id = mine.second!;
    await logFollow(c.db, { clientId: id, input: step({ event: "asked_docs", eventSaid: "طلبنا منه المستندات.", said: "راتبه لا يكفي وحده، نحتاج كفيلاً.", toBroker: "نحتاج تعريف الراتب وكشف الحساب.", nextStep: "متابعة الوسيط", due: "2027-01-03" }), actor: office, now: later(10) });
    await c.db.insert(notes).values({ clientId: id, kind: "note", body: "ملاحظة داخلية عن العميلة.", userId: office.userId, createdAt: later(11) });
    await brokerSay(c.db, { broker: a, clientId: id, text: "  أرسلها   اليوم إن شاء الله. ", ip: "198.51.100.4", now: later(12) });
    const card = (await brokerRequest(c.db, a, id))!;
    expect(card.thread.map((line) => [line.mine, line.file, line.body])).toEqual([
      [true, false, "تطلب تمويلاً شخصياً."],
      [false, false, "نحتاج تعريف الراتب وكشف الحساب."],
      [true, false, "أرسلها اليوم إن شاء الله."],
    ]);
    expect(card).toMatchObject({ standing: "papers", word: "نحتاج تعريف الراتب وكشف الحساب." });
    expect((await brokerRequests(c.db, a)).find((one) => one.id === id)).toMatchObject({ standing: "papers", word: "نحتاج تعريف الراتب وكشف الحساب." });
    const seen = JSON.stringify(card);
    for (const hidden of ["كفيلاً", "طلبنا منه", "ملاحظة داخلية", "متابعة الوسيط", "2027-01-03"]) expect(seen, hidden).not.toContain(hidden);
    // What waits on the broker comes first on their list.
    expect((await brokerRequests(c.db, a))[0]!.id).toBe(id);
  });

  it("is told a request was closed, and never why", async () => {
    const id = (await brokerSubmit(c.db, { broker: a, input: sent({ name: "فهد", said: "يطلب تمويل سيارة." }), now: later(20) })).clientId;
    await closeFollow(c.db, { clientId: id, outcome: "lost", reason: "سجله الائتماني لا يسمح، عليه تعثرات كثيرة.", toBroker: "نعتذر، لم نجد له جهة تمويل الآن.", actor: office, now: later(21) });
    const card = (await brokerRequest(c.db, a, id))!;
    expect(card).toMatchObject({ standing: "closed", word: "نعتذر، لم نجد له جهة تمويل الآن." });
    expect(card.thread.map((line) => line.body)).toEqual(["يطلب تمويل سيارة.", "نعتذر، لم نجد له جهة تمويل الآن."]);
    expect(JSON.stringify(card)).not.toContain("تعثرات");
    // The office's own file ends on the reason, with the word for the broker before it.
    expect(await said(id)).toEqual(["from_broker: يطلب تمويل سيارة.", "to_broker: نعتذر، لم نجد له جهة تمويل الآن.", "status: سجله الائتماني لا يسمح، عليه تعثرات كثيرة."]);
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entityId: id, details: { from: "new", to: "lost", toBroker: true } });
    expect((await listFollow(c.db, { ended: true })).find((one) => one.id === id)).toMatchObject({ last: "سجله الائتماني لا يسمح، عليه تعثرات كثيرة.", brokerSpoke: false });
    // It ended, so it goes after everything of theirs that is still open.
    const rows = await brokerRequests(c.db, a);
    expect(rows[rows.length - 1]!.id).toBe(id);
  });

  it("asks for a closed request to be looked at again by writing on it, and the office reads that with its open ones", async () => {
    const id = (await brokerSubmit(c.db, { broker: a, input: sent({ name: "سعد", said: "يطلب تمويلاً شخصياً." }), now: later(30) })).clientId;
    const quiet = (await brokerSubmit(c.db, { broker: a, input: sent({ name: "ماجد", said: "يطلب رهناً." }), now: later(30) })).clientId;
    for (const one of [id, quiet]) await closeFollow(c.db, { clientId: one, outcome: "lost", reason: "لا جهة تمويل تناسبه.", toBroker: "نعتذر، لم نجد له جهة الآن.", actor: office, now: later(31) });
    const asked = async () => (await listAskedAgain(c.db)).map((one) => one.id);
    // Closed and answered: nobody is asked anything.
    expect(await asked()).not.toContain(id);
    expect(await asked()).not.toContain(quiet);

    await brokerSay(c.db, { broker: a, clientId: id, text: "وجد كفيلاً، هل نعيدها؟", now: later(32) });
    expect((await listAskedAgain(c.db)).find((one) => one.id === id)).toMatchObject({ state: "lost", brokerSpoke: true, last: "وجد كفيلاً، هل نعيدها؟", lastKind: "from_broker" });
    expect(await asked()).not.toContain(quiet);
    // It is not one of the open ones, and stays among the closed.
    expect((await listFollow(c.db)).map((one) => one.id)).not.toContain(id);
    expect((await listFollow(c.db, { ended: true })).find((one) => one.id === id)).toMatchObject({ brokerSpoke: true });

    // The office answers and leaves it closed: a word for the broker alone, and nothing else is taken on a closed request.
    expect(await code(() => logFollow(c.db, { clientId: id, input: step({ said: "اتصلنا به." }), actor: office, now: later(33) }))).toBe("FOLLOW_ENDED");
    expect(await code(() => logFollow(c.db, { clientId: id, input: step({ event: "no_answer", eventSaid: "لم يرد.", toBroker: "حاولنا." }), actor: office, now: later(33) }))).toBe("FOLLOW_ENDED");
    await logFollow(c.db, { clientId: id, input: step({ toBroker: "الكفيل لا يغيّر النتيجة، نعتذر." }), actor: office, now: later(34) });
    expect(await row(id)).toMatchObject({ followState: "lost", nextStep: null, nextStepDue: null });
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entityId: id, details: { toBroker: true } });
    expect(await asked()).not.toContain(id);
    expect((await brokerRequest(c.db, a, id))!).toMatchObject({ standing: "closed", word: "الكفيل لا يغيّر النتيجة، نعتذر." });

    // A paper sent on a closed request asks the same.
    await brokerFile(c.db, { broker: a, clientId: quiet, file: { name: "كفالة.pdf", bytes: pdf("guarantee") }, now: later(35) });
    expect((await listAskedAgain(c.db)).find((one) => one.id === quiet)).toMatchObject({ brokerSpoke: true, lastKind: "broker_file" });

    // Opening it again answers too: the broker reads that it is open, and the office's own line stays last.
    await reopenFollow(c.db, { clientId: quiet, actor: office, now: later(36) });
    expect(await asked()).not.toContain(quiet);
    expect((await brokerRequest(c.db, a, quiet))!).toMatchObject({ standing: "received", word: "أعدنا فتح هذه المعاملة." });
    expect((await said(quiet)).slice(-2)).toEqual(["to_broker: أعدنا فتح هذه المعاملة.", "status: أُعيد فتح المعاملة."]);
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entityId: quiet, details: { from: "lost", to: "new" } });
  });

  it("is not owed an answer by a request that went to another broker", async () => {
    const id = (await brokerSubmit(c.db, { broker: a, input: sent({ name: "تركي", said: "يطلب تمويل سيارة." }), now: later(40) })).clientId;
    expect((await listFollow(c.db)).find((one) => one.id === id)).toMatchObject({ brokerSpoke: true });
    await setRequestBroker(c.db, { clientId: id, brokerId: b.id, actor: office });
    // What the first broker wrote is still the last line, and waits on nobody: the second never wrote.
    expect((await listFollow(c.db)).find((one) => one.id === id)).toMatchObject({ brokerId: b.id, brokerSpoke: false, last: "يطلب تمويل سيارة." });
    expect(await getFollow(c.db, id)).toMatchObject({ brokerSpoke: false });
    await brokerSay(c.db, { broker: b, clientId: id, text: "أنا أتابعها الآن.", now: later(41) });
    expect((await listFollow(c.db)).find((one) => one.id === id)).toMatchObject({ brokerSpoke: true });
    await setRequestBroker(c.db, { clientId: id, brokerId: a.id, actor: office });
    expect((await listFollow(c.db)).find((one) => one.id === id)).toMatchObject({ brokerSpoke: false });
  });

  it("reads nothing when a request with no broker is opened again", async () => {
    const id = (await openRequest(c.db, { input: request({ name: "معاملة بلا وسيط تُقفل" }), actor: office, now })).clientId;
    await logFollow(c.db, { clientId: id, input: step({ said: "اتصلنا به." }), actor: office, now: later(1) });
    await closeFollow(c.db, { clientId: id, outcome: "lost", reason: "العميل انسحب.", actor: office, now: later(2) });
    await reopenFollow(c.db, { clientId: id, actor: office, now: later(3) });
    expect((await said(id)).slice(-1)).toEqual(["status: أُعيد فتح المعاملة."]);
    expect((await said(id)).some((line) => line.startsWith("to_broker"))).toBe(false);
  });

  it("loses everything at once when the broker is stopped", async () => {
    const stopped = await broker("وسيط سيتوقف");
    const id = (await brokerSubmit(c.db, { broker: stopped, input: sent({ name: "عميل الموقوف" }), now })).clientId;
    await updateBroker(c.db, { brokerId: stopped.id, change: { active: false }, actor: office, secret: SECRET, now });
    expect(await readInvite(c.db, { token: stopped.invite, now })).toBeNull();
    // Their requests stay with the office, tied to them, and the office is told the account is stopped.
    expect(await getFollow(c.db, id)).toMatchObject({ brokerId: stopped.id, broker: { id: stopped.id, name: "وسيط سيتوقف", active: false } });
    expect((await brokerChoices(c.db)).map((choice) => choice.id)).not.toContain(stopped.id);
  });
});

describe("a request a broker sends in", () => {
  let mine: BrokerSelf;
  beforeAll(async () => {
    mine = await broker("وسيط الرفع");
  });

  it("lands with the office as a new request nobody has taken, tied to the broker", async () => {
    const { clientId } = await brokerSubmit(c.db, { broker: mine, input: sent({ name: "  ريم   القحطاني ", phone: "050 000 0061", city: "الدمام", kind: "personal", amount: 250_000, said: "  موظفة حكومية،   تريد تمويلاً شخصياً. " }), ip: "198.51.100.9", now });
    expect(await row(clientId)).toMatchObject({
      fullName: "ريم القحطاني",
      phone: "966500000061",
      city: "الدمام",
      followKind: "personal",
      requestedAmount: 250_000,
      followState: "new",
      nextStep: null,
      nextStepDue: null,
      brokerId: mine.id,
      source: "وسيط الرفع",
      // Nobody of the office wrote it, so it is in nobody's hands until someone takes it.
      ownerId: null,
    });
    expect(await c.db.select().from(notes).where(eq(notes.clientId, clientId))).toMatchObject([{ kind: "from_broker", body: "موظفة حكومية، تريد تمويلاً شخصياً.", userId: null, brokerId: mine.id }]);
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entity: "client", entityId: clientId, userId: null, ip: "198.51.100.9", details: { to: "new", opened: true, broker: mine.id, via: "broker" } });
    expect(await listFollow(c.db)).toContainEqual(expect.objectContaining({ id: clientId, ownerId: null, owner: null, brokerId: mine.id, brokerSpoke: true, last: "موظفة حكومية، تريد تمويلاً شخصياً.", lastKind: "from_broker" }));
  });

  it("needs a name and what the client wants, and takes no field the form does not have", async () => {
    const count = async () => (await c.db.select({ id: clients.id }).from(clients)).length;
    const before = await count();
    const send = (over: Record<string, unknown>) => brokerSubmit(c.db, { broker: mine, input: sent(over), now });
    expect(await code(() => send({ said: null }))).toBe("BROKER_EMPTY");
    expect(await code(() => send({ said: "  " }))).toBe("BROKER_EMPTY");
    expect(await code(() => send({ said: "لا" }))).toBe("BROKER_EMPTY");
    expect(await code(() => send({ name: " " }))).toBe("INVALID_INPUT");
    expect(await code(() => send({ name: "س" }))).toBe("INVALID_INPUT");
    expect(await code(() => send({ kind: "villa" }))).toBe("INVALID_INPUT");
    expect(await code(() => send({ amount: -1 }))).toBe("INVALID_INPUT");
    expect(await code(() => send({ phone: "123" }))).toBe("BAD_PHONE");
    expect(await code(() => brokerSubmit(c.db, { broker: mine, input: null, now }))).toBe("INVALID_INPUT");
    expect(await count()).toBe(before);
    // What a form could add by hand is not read: the broker sets neither who it is with, nor a next step, nor its source.
    const { clientId } = await brokerSubmit(c.db, { broker: mine, input: { ...sent({ name: "طلب بحقول زائدة" }), ownerId: office.userId, source: "المدير", nextStep: "حوّلوا المبلغ", due: "2026-12-31", brokerId: 1, state: "won" }, now });
    expect(await row(clientId)).toMatchObject({ ownerId: null, source: "وسيط الرفع", nextStep: null, nextStepDue: null, brokerId: mine.id, followState: "new" });
  });

  it("is kept without a number the office already holds, and the broker is not told whose it is", async () => {
    const held = await openRequest(c.db, { input: request({ name: "عميل قديم", phone: "0500000062" }), actor: office, now });
    const { clientId } = await brokerSubmit(c.db, { broker: mine, input: sent({ name: "الاسم كما كتبه الوسيط", phone: "+966 50 000 0062" }), now });
    expect(await row(clientId)).toMatchObject({ phone: null, brokerId: mine.id, followState: "new" });
    // The office reads which file holds the number. The line is its own, with no broker's number on it.
    expect(await c.db.select().from(notes).where(and(eq(notes.clientId, clientId), eq(notes.kind, "note")))).toMatchObject([{ body: `الجوال الذي كتبه الوسيط مسجل في الملف ${held.fileNo}، فلم يُكتب هنا.`, brokerId: null, userId: null }]);
    const card = (await brokerRequest(c.db, mine, clientId))!;
    expect(card.thread.map((line) => line.body)).toEqual(["يطلب تمويلاً عقارياً."]);
    expect(JSON.stringify(card)).not.toContain(held.fileNo);
    expect(JSON.stringify(card)).not.toContain("عميل قديم");
    // The file that held the number still holds it.
    expect((await row(held.clientId)).phone).toBe("966500000062");
  });

  it("stops at the day's count, and starts again the next day", async () => {
    const busy = await broker("وسيط كثير الرفع");
    // The day in Riyadh began three hours before this one did in London.
    const morning = new Date("2026-12-29T21:00:00Z");
    for (let n = 0; n < BROKER_DAILY.requests; n++) await brokerSubmit(c.db, { broker: busy, input: sent({ name: `عميل رقم ${n + 1}` }), now: new Date(morning.getTime() + n * 60_000) });
    expect(await code(() => brokerSubmit(c.db, { broker: busy, input: sent({ name: "واحد فوق الحد" }), now: later(60) }))).toBe("BROKER_LIMIT");
    expect((await brokerRequests(c.db, busy)).length).toBe(BROKER_DAILY.requests);
    // Another broker's day is their own.
    expect(await code(() => brokerSubmit(c.db, { broker: mine, input: sent({ name: "من وسيط آخر" }), now: later(60) }))).toBe("ok");
    // A minute before midnight in Riyadh is still today, and midnight is tomorrow.
    expect(await code(() => brokerSubmit(c.db, { broker: busy, input: sent({ name: "قبل منتصف الليل" }), now: new Date("2026-12-30T20:59:00Z") }))).toBe("BROKER_LIMIT");
    expect(await code(() => brokerSubmit(c.db, { broker: busy, input: sent({ name: "أول الغد" }), now: new Date("2026-12-30T21:00:00Z") }))).toBe("ok");
  });
});

describe("a word and a file from a broker", () => {
  let mine: BrokerSelf;
  let id: number;
  beforeAll(async () => {
    mine = await broker("وسيط المراسلة");
    id = (await brokerSubmit(c.db, { broker: mine, input: sent({ name: "ماجد", said: "يطلب تمويلاً عقارياً لشراء فيلا." }), now })).clientId;
  });

  it("waits on the request for the office to answer", async () => {
    await logFollow(c.db, { clientId: id, input: step({ said: "اتصلنا بالعميل ووعد بالمستندات.", nextStep: "متابعة المستندات", due: "2027-01-03" }), actor: office, now: later(1) });
    expect((await listFollow(c.db)).find((one) => one.id === id)).toMatchObject({ brokerSpoke: false });
    const at = later(30);
    await brokerSay(c.db, { broker: mine, clientId: id, text: "هل من جديد في المعاملة؟", ip: "198.51.100.20", now: at });
    expect((await c.db.select().from(notes).where(eq(notes.clientId, id)).orderBy(desc(notes.id)).limit(1))[0]).toMatchObject({ kind: "from_broker", body: "هل من جديد في المعاملة؟", userId: null, brokerId: mine.id, createdAt: at });
    // The request moves up the lists, and nothing else about it changes: a broker's word sets no state, step or day.
    expect(await row(id)).toMatchObject({ updatedAt: at, followState: "new", nextStep: "متابعة المستندات", nextStepDue: "2027-01-03", ownerId: office.userId });
    expect(await lastAudit()).toMatchObject({ action: "client.broker_said", entity: "client", entityId: id, userId: null, ip: "198.51.100.20", details: { broker: mine.id } });
    // The log says a word was written, never what it said.
    expect(JSON.stringify((await lastAudit()).details)).not.toContain("جديد");
    expect((await listFollow(c.db)).find((one) => one.id === id)).toMatchObject({ brokerSpoke: true, last: "هل من جديد في المعاملة؟", lastKind: "from_broker" });
    expect((await listBrokers(c.db, { secret: SECRET })).find((line) => line.id === mine.id)).toMatchObject({ open: 1, total: 1, waiting: 1 });
  });

  it("is refused when it says nothing", async () => {
    const before = (await said(id)).length;
    for (const text of ["", "   ", "\n\t", null, undefined, 5, "س".repeat(4001)]) expect(await code(() => brokerSay(c.db, { broker: mine, clientId: id, text, now })), JSON.stringify(text)?.slice(0, 20)).toBe("NOTE_EMPTY");
    expect((await said(id)).length).toBe(before);
    // A long word is kept to its first thousand letters.
    await brokerSay(c.db, { broker: mine, clientId: id, text: "س".repeat(1500), now: later(31) });
    expect([...(await said(id)).at(-1)!.replace("from_broker: ", "")].length).toBe(1000);
  });

  it("is answered by a word to the broker alone, which leaves the request as it was", async () => {
    const before = await row(id);
    const at = later(40);
    // A day that came with the form is not looked at, even one that has passed: a word to the broker writes none.
    await logFollow(c.db, { clientId: id, input: step({ toBroker: "  وصلت المستندات،   وندرسها الآن. ", nextStep: "شيء آخر", due: "2026-01-01", state: "studying" }), actor: office, now: at });
    expect(await row(id)).toMatchObject({ followState: before.followState, nextStep: before.nextStep, nextStepDue: before.nextStepDue, ownerId: before.ownerId, updatedAt: at });
    expect((await c.db.select().from(notes).where(eq(notes.clientId, id)).orderBy(desc(notes.id)).limit(1))[0]).toMatchObject({ kind: "to_broker", body: "وصلت المستندات، وندرسها الآن.", userId: office.userId, brokerId: mine.id });
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entityId: id, details: { toBroker: true } });
    expect((await lastAudit()).details).not.toHaveProperty("to");
    expect(JSON.stringify((await lastAudit()).details)).not.toContain("المستندات");
    expect((await listFollow(c.db)).find((one) => one.id === id)).toMatchObject({ brokerSpoke: false });
    expect((await listBrokers(c.db, { secret: SECRET })).find((line) => line.id === mine.id)).toMatchObject({ waiting: 0 });
    expect((await brokerRequest(c.db, mine, id))!.word).toBe("وصلت المستندات، وندرسها الآن.");
  });

  it("keeps the office's own account as the last line when a follow-up carries a word for the broker too", async () => {
    await brokerSay(c.db, { broker: mine, clientId: id, text: "العميل مستعجل.", now: later(50) });
    await logFollow(c.db, { clientId: id, input: step({ event: "got_docs", eventSaid: "وصلت المستندات.", said: "ينقصها كشف الحساب.", toBroker: "ينقصنا كشف حساب ثلاثة أشهر.", nextStep: "طلب كشف الحساب", due: "2027-01-03" }), actor: office, now: later(51) });
    expect((await said(id)).slice(-3)).toEqual(["from_broker: العميل مستعجل.", "to_broker: ينقصنا كشف حساب ثلاثة أشهر.", "follow: وصلت المستندات. ينقصها كشف الحساب."]);
    expect(await row(id)).toMatchObject({ followState: "studying", nextStep: "طلب كشف الحساب", nextStepDue: "2027-01-03" });
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entityId: id, details: { from: "new", to: "studying", event: "got_docs", toBroker: true } });
    expect((await listFollow(c.db)).find((one) => one.id === id)).toMatchObject({ last: "وصلت المستندات. ينقصها كشف الحساب.", brokerSpoke: false });
    expect((await brokerRequest(c.db, mine, id))!).toMatchObject({ standing: "studying", word: "ينقصنا كشف حساب ثلاثة أشهر." });
  });

  it("cannot be answered on a request no broker follows", async () => {
    const plain = (await openRequest(c.db, { input: request({ name: "بلا وسيط" }), actor: office, now })).clientId;
    expect(await code(() => logFollow(c.db, { clientId: plain, input: step({ toBroker: "كلمة لمن؟" }), actor: office, now }))).toBe("NO_BROKER");
    expect(await code(() => logFollow(c.db, { clientId: plain, input: step({ said: "اتصلنا به.", toBroker: "كلمة لمن؟" }), actor: office, now }))).toBe("NO_BROKER");
    expect(await said(plain)).toEqual([]);
    // Closing it with a word for a broker it does not have closes it and writes the reason alone.
    await closeFollow(c.db, { clientId: plain, outcome: "lost", reason: "لم يرد", toBroker: "كلمة لمن؟", actor: office, now });
    expect(await said(plain)).toEqual(["status: لم يرد"]);
    expect((await lastAudit()).details).toEqual({ from: "new", to: "lost" });
  });

  it("keeps a file in the tray of the request, shown to the broker by its name alone", async () => {
    const bytes = pdf("تعريف راتب ماجد");
    const at = later(60);
    await brokerFile(c.db, { broker: mine, clientId: id, file: { name: "../../تعريف الراتب.exe", bytes }, ip: "198.51.100.20", now: at });
    const [paper] = await c.db.select().from(documents).where(eq(documents.clientId, id));
    expect(paper).toMatchObject({ code: INBOX_PAPER, status: "received" });
    const [kept] = await c.db.select().from(documentFiles).where(eq(documentFiles.docId, paper!.id));
    // Named by what it really is, with no folder and no borrowed extension, and uploaded by nobody of the office.
    expect(kept).toMatchObject({ name: "تعريف الراتب.pdf", kind: "pdf", size: bytes.length, uploadedBy: null });
    expect(new Uint8Array((await c.db.select().from(fileBlobs).where(eq(fileBlobs.fileId, kept!.id)))[0]!.data)).toEqual(bytes);
    expect((await said(id)).at(-1)).toBe("broker_file: تعريف الراتب.pdf");
    expect((await c.db.select().from(notes).where(eq(notes.clientId, id)).orderBy(desc(notes.id)).limit(1))[0]).toMatchObject({ brokerId: mine.id, userId: null, createdAt: at });
    expect((await row(id)).updatedAt).toEqual(at);
    expect(await lastAudit()).toMatchObject({ action: "doc.upload", entity: "client", entityId: id, userId: null, ip: "198.51.100.20", details: { paper: INBOX_PAPER, fileId: kept!.id, kind: "pdf", size: bytes.length, via: "broker" } });
    // The broker reads the name in the talk, and is handed nothing that leads to the file itself.
    const card = (await brokerRequest(c.db, mine, id))!;
    expect(card.thread.at(-1)).toMatchObject({ mine: true, file: true, body: "تعريف الراتب.pdf" });
    expect(JSON.stringify(card)).not.toContain(`"fileId"`);
    // The office finds it on the request, and its broker's file waits for an answer like a word does.
    const seen = (await getFollow(c.db, id))!;
    expect(seen.files).toEqual([{ id: kept!.id, name: "تعريف الراتب.pdf" }]);
    expect(seen).toMatchObject({ brokerSpoke: true, lastKind: "broker_file" });
  });

  it("keeps the same file once, and refuses what is not a paper or is too large", async () => {
    const files = async () => (await c.db.select({ id: documentFiles.id }).from(documentFiles).innerJoin(documents, eq(documents.id, documentFiles.docId)).where(eq(documents.clientId, id))).length;
    const before = { files: await files(), lines: (await said(id)).length };
    await brokerFile(c.db, { broker: mine, clientId: id, file: { name: "نسخة ثانية.pdf", bytes: pdf("تعريف راتب ماجد") }, now: later(61) });
    expect(await files()).toBe(before.files);
    expect((await said(id)).length).toBe(before.lines);
    expect(await code(() => brokerFile(c.db, { broker: mine, clientId: id, file: { name: "برنامج.pdf", bytes: new TextEncoder().encode("MZ this is not a pdf") }, now }))).toBe("FILE_TYPE");
    expect(await code(() => brokerFile(c.db, { broker: mine, clientId: id, file: { name: "فارغ.pdf", bytes: new Uint8Array() }, now }))).toBe("FILE_TYPE");
    const large = new Uint8Array(FILE_MAX_BYTES + 1);
    large.set(pdf("كبير"));
    expect(await code(() => brokerFile(c.db, { broker: mine, clientId: id, file: { name: "كبير.pdf", bytes: large }, now }))).toBe("FILE_TOO_LARGE");
    expect(await files()).toBe(before.files);
    expect((await said(id)).length).toBe(before.lines);
  });

  it("stops at the day's count of words and of files, and starts again the next day", async () => {
    const busy = await broker("وسيط كثير الكلام");
    const first = (await brokerSubmit(c.db, { broker: busy, input: sent({ name: "عميل أول" }), now })).clientId;
    const second = (await brokerSubmit(c.db, { broker: busy, input: sent({ name: "عميل ثان" }), now })).clientId;
    // What they wrote when sending the two requests in counts too: the day's words are counted across all of their requests.
    const written = 2;
    await c.db.insert(notes).values(Array.from({ length: BROKER_DAILY.words - written - 1 }, (_, n) => ({ clientId: n % 2 ? first : second, kind: "from_broker", body: `كلمة ${n}`, brokerId: busy.id, createdAt: later(n) })));
    expect(await code(() => brokerSay(c.db, { broker: busy, clientId: first, text: "آخر كلمة اليوم", now: later(200) }))).toBe("ok");
    expect(await code(() => brokerSay(c.db, { broker: busy, clientId: first, text: "واحدة فوق الحد", now: later(201) }))).toBe("BROKER_LIMIT");
    expect(await code(() => brokerSay(c.db, { broker: busy, clientId: second, text: "واحدة فوق الحد", now: later(201) }))).toBe("BROKER_LIMIT");
    // The office's words to them are not theirs, and another broker's day is their own.
    await logFollow(c.db, { clientId: first, input: step({ toBroker: "وصلتنا رسائلك." }), actor: office, now: later(202) });
    expect(await code(() => brokerSay(c.db, { broker: mine, clientId: id, text: "من وسيط آخر", now: later(203) }))).toBe("ok");
    expect(await code(() => brokerSay(c.db, { broker: busy, clientId: first, text: "أول الغد", now: new Date("2026-12-30T21:00:00Z") }))).toBe("ok");

    await c.db.insert(notes).values(Array.from({ length: BROKER_DAILY.files - 1 }, (_, n) => ({ clientId: first, kind: "broker_file", body: `ملف ${n}.pdf`, brokerId: busy.id, createdAt: later(n) })));
    expect(await code(() => brokerFile(c.db, { broker: busy, clientId: second, file: { name: "آخر ملف.pdf", bytes: pdf("آخر ملف اليوم") }, now: later(210) }))).toBe("ok");
    expect(await code(() => brokerFile(c.db, { broker: busy, clientId: second, file: { name: "فوق الحد.pdf", bytes: pdf("فوق الحد") }, now: later(211) }))).toBe("UPLOAD_LIMIT");
    expect(await code(() => brokerFile(c.db, { broker: busy, clientId: second, file: { name: "أول الغد.pdf", bytes: pdf("أول الغد") }, now: new Date("2026-12-30T21:00:00Z") }))).toBe("ok");
  });

  it("stops when the tray of a request is full of files nobody sorted", async () => {
    const full = await broker("وسيط الصينية الممتلئة");
    const clientId = (await brokerSubmit(c.db, { broker: full, input: sent({ name: "عميل بملفات كثيرة" }), now })).clientId;
    // Thirty files over two days, so the day's count is not what stops the next one.
    for (let n = 0; n < TRAY_MAX_FILES; n++) {
      await brokerFile(c.db, { broker: full, clientId, file: { name: `ملف ${n + 1}.pdf`, bytes: pdf(`ملف رقم ${n + 1}`) }, now: n < 20 ? new Date("2026-12-28T07:00:00Z") : new Date("2026-12-29T07:00:00Z") });
    }
    expect(await code(() => brokerFile(c.db, { broker: full, clientId, file: { name: "الزائد.pdf", bytes: pdf("الزائد") }, now }))).toBe("FILE_LIMIT");
    expect((await getFollow(c.db, clientId))!.files).toHaveLength(TRAY_MAX_FILES);
  });
});

describe("the office's side of its brokers", () => {
  it("writes a request as coming through a broker, with its own first line kept from them", async () => {
    const through = await broker("وسيط من المكتب");
    const opened = await openRequest(c.db, { input: request({ name: "عميل أدخله المكتب", source: "اسم آخر كُتب باليد", said: "اتصل الوسيط وأعطانا بياناته." }), actor: office, now, brokerId: through.id });
    // The broker's name stands as who brought it, whatever was typed there.
    expect(await row(opened.clientId)).toMatchObject({ brokerId: through.id, source: "وسيط من المكتب", ownerId: office.userId });
    expect(await said(opened.clientId)).toEqual(["follow: اتصل الوسيط وأعطانا بياناته."]);
    expect(await lastAudit()).toMatchObject({ action: "client.follow", details: { to: "new", opened: true, broker: through.id } });
    expect((await lastAudit()).details).not.toHaveProperty("via");
    // The broker finds the request on their page, with nothing of what the office wrote about it.
    expect((await brokerRequest(c.db, through, opened.clientId))!).toMatchObject({ name: "عميل أدخله المكتب", standing: "received", word: null, thread: [] });
    expect(await code(() => openRequest(c.db, { input: request({ name: "وسيط غير موجود" }), actor: office, now, brokerId: 9999 }))).toBe("NOT_FOUND");
    expect(await code(() => openRequest(c.db, { input: request({ name: "رفع بلا وسيط" }), actor: system, now, byBroker: true }))).toBe("NO_BROKER");
  });

  it("ties a request to a broker, or to none, and starts a new talk when it changes hands", async () => {
    const first = await broker("الوسيط الأول للمعاملة");
    const second = await broker("الوسيط الثاني للمعاملة");
    const id = (await openRequest(c.db, { input: request({ name: "معاملة تنتقل", source: "معرفة شخصية" }), actor: office, now })).clientId;

    // What a person wrote as its source stays, since no broker's name stood there.
    await setRequestBroker(c.db, { clientId: id, brokerId: first.id, actor: office });
    expect(await row(id)).toMatchObject({ brokerId: first.id, source: "الوسيط الأول للمعاملة" });
    expect(await lastAudit()).toMatchObject({ action: "client.broker", entity: "client", entityId: id, details: { from: null, to: first.id } });
    await logFollow(c.db, { clientId: id, input: step({ toBroker: "كلمة للوسيط الأول." }), actor: office, now: later(1) });
    await brokerSay(c.db, { broker: first, clientId: id, text: "رد الوسيط الأول.", now: later(2) });

    await setRequestBroker(c.db, { clientId: id, brokerId: second.id, actor: office });
    expect(await row(id)).toMatchObject({ brokerId: second.id, source: "الوسيط الثاني للمعاملة" });
    expect(await lastAudit()).toMatchObject({ action: "client.broker", details: { from: first.id, to: second.id } });
    // The first broker no longer reaches it, and the second reads none of what was said to the first.
    expect(await brokerRequest(c.db, first, id)).toBeNull();
    expect(await code(() => brokerSay(c.db, { broker: first, clientId: id, text: "ما زلت هنا؟", now }))).toBe("NOT_FOUND");
    expect((await brokerRequest(c.db, second, id))!).toMatchObject({ thread: [], word: null });
    // The first broker's last word is not the second's: the request does not wait on an answer to someone who left.
    await logFollow(c.db, { clientId: id, input: step({ toBroker: "كلمة للوسيط الثاني." }), actor: office, now: later(3) });
    expect((await brokerRequest(c.db, second, id))!.thread.map((line) => line.body)).toEqual(["كلمة للوسيط الثاني."]);
    // The office still reads all of it on its own file.
    expect(await said(id)).toEqual(["to_broker: كلمة للوسيط الأول.", "from_broker: رد الوسيط الأول.", "to_broker: كلمة للوسيط الثاني."]);

    // Back to the first: they read their own talk again, and not the second's.
    await setRequestBroker(c.db, { clientId: id, brokerId: first.id, actor: office });
    expect((await brokerRequest(c.db, first, id))!.thread.map((line) => line.body)).toEqual(["كلمة للوسيط الأول.", "رد الوسيط الأول."]);

    const before = await audits();
    await setRequestBroker(c.db, { clientId: id, brokerId: first.id, actor: office });
    expect(await audits()).toBe(before);
    await setRequestBroker(c.db, { clientId: id, brokerId: null, actor: office });
    // With no broker the name that followed the broker leaves with them: the request is not theirs, in name either.
    expect(await row(id)).toMatchObject({ brokerId: null, source: null });
    expect((await listBrokers(c.db, { secret: SECRET })).find((line) => line.id === first.id)).toMatchObject({ loose: [] });
    expect(await brokerRequest(c.db, first, id)).toBeNull();
    expect(await lastAudit()).toMatchObject({ action: "client.broker", details: { from: first.id, to: null } });
    expect(await code(() => setRequestBroker(c.db, { clientId: 9999, brokerId: first.id, actor: office }))).toBe("NOT_FOUND");
    expect(await code(() => setRequestBroker(c.db, { clientId: id, brokerId: 9999, actor: office }))).toBe("NOT_FOUND");
    expect((await row(id)).brokerId).toBeNull();
  });

  it("leaves a source a person wrote by hand when the broker changes", async () => {
    const first = await broker("وسيط له مصدر مكتوب");
    const second = await broker("وسيط يأخذ مكانه");
    const id = (await openRequest(c.db, { input: request({ name: "معاملة بمصدر مكتوب" }), actor: office, now, brokerId: first.id })).clientId;
    await c.db.update(clients).set({ source: "عن طريق أخيه" }).where(eq(clients.id, id));
    await setRequestBroker(c.db, { clientId: id, brokerId: second.id, actor: office });
    expect(await row(id)).toMatchObject({ brokerId: second.id, source: "عن طريق أخيه" });
    // And when the request is left with no broker.
    await setRequestBroker(c.db, { clientId: id, brokerId: null, actor: office });
    expect(await row(id)).toMatchObject({ brokerId: null, source: "عن طريق أخيه" });
  });

  it("renames a broker on the requests that carry their name, and changes nothing when nothing changed", async () => {
    const renamed = await broker("وسيط قبل التسمية", "0500000071");
    const tied = (await openRequest(c.db, { input: request({ name: "معاملة باسمه" }), actor: office, now, brokerId: renamed.id })).clientId;
    const other = (await openRequest(c.db, { input: request({ name: "معاملة بمصدر آخر" }), actor: office, now, brokerId: renamed.id })).clientId;
    await c.db.update(clients).set({ source: "عن طريق جاره" }).where(eq(clients.id, other));
    const loose = (await openRequest(c.db, { input: request({ name: "معاملة غير مربوطة", source: "وسيط قبل التسمية" }), actor: office, now })).clientId;
    const change = (brokerId: number, fields: { name?: unknown; phone?: string | null; active?: boolean }, at: Date = now) => updateBroker(c.db, { brokerId, change: fields, actor: office, secret: SECRET, now: at });

    const before = await audits();
    expect(await change(renamed.id, { name: "وسيط قبل التسمية", phone: "050 000 0071", active: true })).toEqual({ changed: [] });
    expect(await change(renamed.id, {})).toEqual({ changed: [] });
    expect(await audits()).toBe(before);

    expect(await change(renamed.id, { name: "  وسيط   بعد التسمية " }, later(5))).toEqual({ changed: ["name"] });
    expect(await brokerRow(renamed.id)).toMatchObject({ name: "وسيط بعد التسمية", phone: "966500000071", active: true, updatedAt: later(5) });
    expect((await row(tied)).source).toBe("وسيط بعد التسمية");
    // A source a person wrote stays, and a file that is not tied to them is not theirs to rename.
    expect((await row(other)).source).toBe("عن طريق جاره");
    expect((await row(loose)).source).toBe("وسيط قبل التسمية");
    expect(await lastAudit()).toMatchObject({ action: "broker.update", entity: "broker", entityId: renamed.id, details: { changed: ["name"] } });
    expect((await lastAudit()).details).not.toHaveProperty("invited");
    // A new name changes nothing about their way in: the invitation that waited is the same one.
    expect(await readInvite(c.db, { token: renamed.invite, now })).toEqual({ id: renamed.id, name: "وسيط بعد التسمية", phone: "966500000071" });

    const taken = await broker("اسم مأخوذ", "0500000073");
    expect(await code(() => change(renamed.id, { name: "اسم  مأخوذ" }))).toBe("BROKER_KNOWN");
    expect(await code(() => change(renamed.id, { name: "س" }))).toBe("INVALID_INPUT");
    // A broker is never left without a mobile, or with one that is not a number or is another's.
    for (const phone of ["123", "", null]) expect(await code(() => change(renamed.id, { phone })), JSON.stringify(phone)).toBe("BAD_PHONE");
    expect(await code(() => change(renamed.id, { phone: "+966 50 000 0073" }))).toBe("PHONE_TAKEN");
    expect(await code(() => change(9999, { active: false }))).toBe("NOT_FOUND");
    // Its own name typed another way is not another broker's, and its own mobile is not taken.
    expect(await code(() => change(taken.id, { name: "اسم مأخوذ ", phone: "0500000073" }))).toBe("ok");
    expect(await brokerRow(renamed.id)).toMatchObject({ name: "وسيط بعد التسمية", phone: "966500000071" });
  });

  it("starts a broker over from a new invitation when their mobile changes", async () => {
    const moved = await broker("وسيط غيّر جواله", "0500000081");
    await joined(moved.id);
    await c.db.update(brokers).set({ failedLogins: 2, lockedUntil: later(15) }).where(eq(brokers.id, moved.id));
    await c.db.insert(brokerSessions).values({ tokenHash: tokenHash("a-session-on-the-old-number"), brokerId: moved.id, expiresAt: days(30) });

    expect(await updateBroker(c.db, { brokerId: moved.id, change: { phone: "0500000082" }, actor: office, secret: SECRET, now: later(3) })).toEqual({ changed: ["phone"] });
    // The number is the name they sign in by, and the invitation went to the old one: whoever holds the old number keeps no way in.
    const kept = await brokerRow(moved.id);
    expect(kept).toMatchObject({ phone: "966500000082", passwordHash: null, failedLogins: 0, lockedUntil: null, inviteExpiresAt: new Date(later(3).getTime() + INVITE_DAYS * 86_400_000) });
    expect(await c.db.select().from(brokerSessions).where(eq(brokerSessions.brokerId, moved.id))).toEqual([]);
    const shown = await line(moved.id, later(3));
    expect(shown).toMatchObject({ access: "invited", phone: "966500000082" });
    expect(shown.invite!.token).not.toBe(moved.invite);
    expect(await readInvite(c.db, { token: moved.invite, now: later(3) })).toBeNull();
    expect(await readInvite(c.db, { token: shown.invite!.token, now: later(3) })).toMatchObject({ id: moved.id, phone: "966500000082" });
    expect(await lastAudit()).toMatchObject({ action: "broker.update", entity: "broker", entityId: moved.id, details: { changed: ["phone"], invited: true } });
    // The log says a mobile changed, and holds neither the old nor the new one, nor the invitation.
    expect(JSON.stringify(await lastAudit())).not.toMatch(/96650000008\d/);
    expect(JSON.stringify(await lastAudit())).not.toContain(shown.invite!.token);

    // Stopped and given a new mobile at once: the sessions end, and the invitation waits for when they work again.
    await joined(moved.id);
    expect(await updateBroker(c.db, { brokerId: moved.id, change: { phone: "0500000083", active: false }, actor: office, secret: SECRET, now: later(4) })).toEqual({ changed: ["phone", "active"] });
    expect(await brokerRow(moved.id)).toMatchObject({ phone: "966500000083", active: false, passwordHash: null });
    expect(await line(moved.id, later(4))).toMatchObject({ access: "stopped", invite: null });
    expect(await lastAudit()).toMatchObject({ details: { changed: ["phone", "active"], active: false, invited: true } });
  });

  it("ties to a broker the files written under their name before they had an account", async () => {
    const add = async (name: string, source: string | null) => (await openRequest(c.db, { input: request({ name, source }), actor: system, now })).clientId;
    const exact = await add("مكتوبة باسمه", "أبو راشد");
    const typed = await add("مكتوبة بهمزة أخرى", "ابو  راشد");
    const longer = await add("اسم أطول", "أبو راشد العتيبي");
    const none = await add("بلا مصدر", null);
    const late = await broker("أبو راشد");
    const other = await broker("وسيط آخر تماماً");
    const already = (await openRequest(c.db, { input: request({ name: "مربوطة بغيره" }), actor: system, now, brokerId: other.id })).clientId;
    await c.db.update(clients).set({ source: "أبو راشد" }).where(eq(clients.id, already));

    expect((await listBrokers(c.db, { secret: SECRET })).find((line) => line.id === late.id)).toMatchObject({ open: 0, total: 0, loose: [{ id: exact, name: "مكتوبة باسمه" }, { id: typed, name: "مكتوبة بهمزة أخرى" }] });
    expect(await brokerRequests(c.db, late)).toEqual([]);
    const before = await audits();
    expect(await tieLooseFiles(c.db, { brokerId: late.id, actor: office })).toEqual({ tied: 2 });
    expect(await row(exact)).toMatchObject({ brokerId: late.id, source: "أبو راشد" });
    // The name is written as the broker's own once the file is theirs.
    expect(await row(typed)).toMatchObject({ brokerId: late.id, source: "أبو راشد" });
    expect((await row(longer)).brokerId).toBeNull();
    expect((await row(none)).brokerId).toBeNull();
    expect((await row(already)).brokerId).toBe(other.id);
    expect(await audits()).toBe(before + 2);
    expect(await lastAudit()).toMatchObject({ action: "client.broker", entity: "client", details: { to: late.id } });
    expect((await brokerRequests(c.db, late)).map((found) => found.id).sort()).toEqual([exact, typed].sort());
    expect((await listBrokers(c.db, { secret: SECRET })).find((line) => line.id === late.id)).toMatchObject({ open: 2, total: 2, waiting: 0, loose: [] });
    // Nothing is left to tie, and nothing is written for it.
    expect(await tieLooseFiles(c.db, { brokerId: late.id, actor: office })).toEqual({ tied: 0 });
    expect(await audits()).toBe(before + 2);
    expect(await code(() => tieLooseFiles(c.db, { brokerId: 9999, actor: office }))).toBe("NOT_FOUND");
  });

  it("lists its brokers, the working ones first, with how much of their work is open", async () => {
    const fresh = await testDb();
    try {
      const add = async (name: string) => (await createBroker(fresh.db, { name, phone: mobile(), actor: system, secret: SECRET, now })).id;
      const zayd = await add("زيد");
      const badr = await add("بدر");
      const stopped = await add("أحمد الموقوف");
      const send = async (brokerId: number, name: string) => (await brokerSubmit(fresh.db, { broker: { id: brokerId, name: "" }, input: sent({ name }), now })).clientId;
      const one = await send(badr, "أولى");
      const two = await send(badr, "ثانية");
      const three = await send(badr, "ثالثة");
      await send(stopped, "معاملة الموقوف");
      await logFollow(fresh.db, { clientId: one, input: step({ said: "بدأنا بها." }), actor: system, now });
      await closeFollow(fresh.db, { clientId: two, outcome: "won", reason: "صُرف التمويل", actor: system, now });
      await updateBroker(fresh.db, { brokerId: stopped, change: { active: false }, actor: system, secret: SECRET, now });
      const lines = await listBrokers(fresh.db, { secret: SECRET, now });
      expect(lines.map((line) => [line.name, line.active, line.open, line.total, line.waiting])).toEqual([
        // Open requests where the last word is theirs wait on the office. A closed one does not.
        ["بدر", true, 2, 3, 1],
        ["زيد", true, 0, 0, 0],
        ["أحمد الموقوف", false, 1, 1, 1],
      ]);
      expect(three).toBeGreaterThan(two);
      // The working ones were just invited, and their invitations are there to be sent. A stopped one's is not shown.
      expect(lines.map((one) => [one.access, one.invite?.token.length ?? null])).toEqual([
        ["invited", 32],
        ["invited", 32],
        ["stopped", null],
      ]);
      expect((await brokerChoices(fresh.db)).map((choice) => choice.name)).toEqual(["بدر", "زيد"]);
      expect(lines.find((one) => one.id === zayd)).toMatchObject({ lastSeenAt: null, loose: [] });
      expect(await listBrokers(fresh.db, { secret: SECRET, now })).toEqual(lines);
    } finally {
      await fresh.close();
    }
  });

  it("has no brokers until one is added", async () => {
    const fresh = await testDb();
    try {
      expect(await listBrokers(fresh.db, { secret: SECRET })).toEqual([]);
      expect(await brokerChoices(fresh.db)).toEqual([]);
    } finally {
      await fresh.close();
    }
  });
});

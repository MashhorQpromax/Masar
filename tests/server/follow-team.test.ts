import { asc, desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultDealInput } from "@/domain/deal";
import { INBOX_PAPER } from "@/domain/documents";
import type { Connection } from "@/server/db/client";
import { auditLog, clients, documentFiles, notes, users } from "@/server/db/schema";
import { startDeal } from "@/server/deals/service";
import { addPaperFile } from "@/server/documents/service";
import { addFollowFile, assignRequest, closeFollow, endedCount, getFollow, listAskedAgain, listFollow, logFollow, openFollowFile, openRequest, reopenFollow, takeRequest, teamOf, type Seen } from "@/server/follow/service";
import { createBroker } from "@/server/brokers/service";
import { brokerSay, brokerSubmit } from "@/server/brokers/portal";
import { testDb } from "../helpers/db";

let c: Connection;
// A Wednesday morning in Riyadh.
const now = new Date("2026-12-30T07:00:00Z");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
const id: Record<string, number> = {};
const system = { userId: null, ip: "10.0.0.7" };
const as = (name: string) => ({ userId: id[name]!, ip: "10.0.0.7" });
/** What a person kept to their own requests is shown. */
const only = (name: string): Seen => ({ only: id[name]! });

beforeAll(async () => {
  c = await testDb();
  for (const [name, role, active] of [
    ["عبدالله", "admin", true],
    ["منى", "analyst", true],
    ["خالد", "officer", true],
    ["سلمان", "clerk", true],
    ["هيفاء", "clerk", true],
    ["راشد", "viewer", true],
    ["فيصل", "clerk", false],
  ] as const) {
    const [row] = await c.db.insert(users).values({ name, email: `${name}@test.local`, role, active, passwordHash: "x" }).returning({ id: users.id });
    id[name] = row!.id;
  }
});
afterAll(async () => {
  await c.close();
});

const code = async (run: () => Promise<unknown>) => run().then(() => "ok", (error) => error.code ?? String(error));
const row = async (clientId: number) => (await c.db.select().from(clients).where(eq(clients.id, clientId)))[0]!;
const said = async (clientId: number) => (await c.db.select().from(notes).where(eq(notes.clientId, clientId)).orderBy(asc(notes.id))).map((note) => `${note.kind}: ${note.body}`);
const lastAudit = async () => (await c.db.select().from(auditLog).orderBy(desc(auditLog.id)).limit(1))[0]!;
const audits = async () => (await c.db.select({ id: auditLog.id }).from(auditLog)).length;
const request = (over: Record<string, unknown> = {}) => ({ name: "خالد", phone: null, city: null, kind: null, amount: null, source: null, said: null, nextStep: null, due: null, ...over });
const step = (over: Record<string, unknown> = {}) => ({ event: null, eventSaid: null, said: null, toBroker: null, state: null, nextStep: null, due: null, ...over });
const pdf = (text: string) => new TextEncoder().encode(`%PDF-1.4\n${text}\n%%EOF\n`);
/** A request opened by a person, by the system when `by` is null, or given to someone at once. */
const open = async (name: string, by: string | null, ownerId?: number | null) =>
  (await openRequest(c.db, { input: request({ name }), actor: by ? as(by) : system, now, ...(ownerId !== undefined ? { ownerId } : {}) })).clientId;

describe("the people who work requests", () => {
  it("are everyone who can still sign in and holds the work of the app, by name", async () => {
    expect(await teamOf(c.db)).toEqual([
      { id: id["خالد"], name: "خالد" },
      { id: id["سلمان"], name: "سلمان" },
      { id: id["عبدالله"], name: "عبدالله" },
      { id: id["منى"], name: "منى" },
      { id: id["هيفاء"], name: "هيفاء" },
    ]);
  });
});

describe("whose a request is", () => {
  it("is the person's who wrote it, and nobody's when no person did", async () => {
    const mine = await open("كتبها سلمان", "سلمان");
    expect((await row(mine)).ownerId).toBe(id["سلمان"]);
    expect((await listFollow(c.db)).find((found) => found.id === mine)).toMatchObject({ ownerId: id["سلمان"], owner: "سلمان" });
    const nobodys = await open("كتبها النظام", null);
    expect((await row(nobodys)).ownerId).toBeNull();
    expect((await getFollow(c.db, nobodys))!).toMatchObject({ ownerId: null, owner: null });
  });

  it("can be given at once to another person, or to nobody", async () => {
    const before = await audits();
    const given = await open("أُعطيت لهيفاء", "عبدالله", id["هيفاء"]);
    expect((await row(given)).ownerId).toBe(id["هيفاء"]);
    expect(await lastAudit()).toMatchObject({ action: "client.assign", entity: "client", entityId: given, userId: id["عبدالله"], details: { from: id["عبدالله"], to: id["هيفاء"] } });
    // The file, the request, and who it went to: three lines in the log.
    expect(await audits()).toBe(before + 3);

    const left = await open("تُركت بلا مسؤول", "عبدالله", null);
    expect((await row(left)).ownerId).toBeNull();
    expect(await lastAudit()).toMatchObject({ action: "client.assign", entityId: left, details: { from: id["عبدالله"], to: null } });

    // Naming oneself is not giving it to anyone.
    const own = await open("لنفسه", "عبدالله", id["عبدالله"]);
    expect((await row(own)).ownerId).toBe(id["عبدالله"]);
    expect((await lastAudit()).action).toBe("client.follow");
  });

  it("is not given to someone who does not work requests, who was stopped, or who is not there", async () => {
    const count = async () => (await c.db.select({ id: clients.id }).from(clients)).length;
    const before = await count();
    for (const ownerId of [id["راشد"]!, id["فيصل"]!, 9999]) expect(await code(() => open("لا تُعطى", "عبدالله", ownerId)), String(ownerId)).toBe("ASSIGN_REFUSED");
    expect(await count()).toBe(before);
  });
});

describe("taking a request", () => {
  it("happens with the first word a person writes about one nobody took", async () => {
    const free = await open("بلا مسؤول", null);
    // The system writing about it takes nothing.
    await logFollow(c.db, { clientId: free, input: step({ said: "وصلت رسالة من العميل." }), actor: system, now: later(1) });
    expect((await row(free)).ownerId).toBeNull();
    expect((await lastAudit()).details).not.toHaveProperty("took");
    await logFollow(c.db, { clientId: free, input: step({ said: "اتصلت به." }), actor: as("سلمان"), now: later(2) });
    expect((await row(free)).ownerId).toBe(id["سلمان"]);
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entityId: free, userId: id["سلمان"], details: { from: "new", to: "new", took: true } });
    // A word from someone else about a request that is taken leaves it where it is.
    await logFollow(c.db, { clientId: free, input: step({ said: "راجعتها." }), actor: as("عبدالله"), now: later(3) });
    expect((await row(free)).ownerId).toBe(id["سلمان"]);
    expect((await lastAudit()).details).not.toHaveProperty("took");
  });

  it("happens with a word to its broker alone, and with closing it", async () => {
    const through = await createBroker(c.db, { name: "وسيط الاستلام", phone: "0500000091", actor: as("عبدالله"), secret: "a-secret-for-tests-only", now });
    const sent = (await brokerSubmit(c.db, { broker: { id: through.id, name: "وسيط الاستلام" }, input: { name: "رفعها الوسيط", phone: null, city: null, kind: null, amount: null, said: "يطلب تمويلاً." }, now })).clientId;
    expect((await row(sent)).ownerId).toBeNull();
    await logFollow(c.db, { clientId: sent, input: step({ toBroker: "استلمناها وسنبدأ." }), actor: as("هيفاء"), now: later(1) });
    expect(await row(sent)).toMatchObject({ ownerId: id["هيفاء"], followState: "new" });
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entityId: sent, details: { toBroker: true, took: true } });

    const closed = await open("أُقفلت قبل أن تُستلم", null);
    await closeFollow(c.db, { clientId: closed, outcome: "lost", reason: "رقم خاطئ", actor: as("سلمان"), now: later(2), seen: only("سلمان") });
    expect(await row(closed)).toMatchObject({ ownerId: id["سلمان"], followState: "lost" });
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entityId: closed, details: { from: "new", to: "lost", took: true } });
    // So the person who closed it still finds it, and can open it again.
    expect((await listFollow(c.db, { ended: true, seen: only("سلمان") })).map((found) => found.id)).toContain(closed);
    await reopenFollow(c.db, { clientId: closed, actor: as("سلمان"), now: later(3), seen: only("سلمان") });
    expect(await row(closed)).toMatchObject({ ownerId: id["سلمان"], followState: "new" });
    // Closing a request that is someone's leaves it theirs.
    await closeFollow(c.db, { clientId: closed, outcome: "lost", reason: "رقم خاطئ", actor: as("عبدالله"), now: later(4) });
    expect((await row(closed)).ownerId).toBe(id["سلمان"]);
    expect((await lastAudit()).details).not.toHaveProperty("took");
  });

  it("is said outright too, and is refused once someone else has it", async () => {
    const free = await open("تنتظر من يستلمها", null);
    await takeRequest(c.db, { clientId: free, actor: as("سلمان"), seen: only("سلمان") });
    expect((await row(free)).ownerId).toBe(id["سلمان"]);
    expect(await lastAudit()).toMatchObject({ action: "client.assign", entity: "client", entityId: free, userId: id["سلمان"], details: { from: null, to: id["سلمان"], took: true } });
    // Taking what is already one's own changes nothing and writes nothing.
    const before = await audits();
    await takeRequest(c.db, { clientId: free, actor: as("سلمان"), seen: only("سلمان") });
    expect(await audits()).toBe(before);
    // Someone who sees every request is told it is taken. Someone kept to their own is told nothing of it.
    expect(await code(() => takeRequest(c.db, { clientId: free, actor: as("خالد") }))).toBe("FOLLOW_TAKEN");
    expect(await code(() => takeRequest(c.db, { clientId: free, actor: as("هيفاء"), seen: only("هيفاء") }))).toBe("NOT_FOUND");
    expect((await row(free)).ownerId).toBe(id["سلمان"]);
    // Nobody is signed in on a build with invented data: there is no one to take it.
    const other = await open("لا يستلمها أحد", null);
    await takeRequest(c.db, { clientId: other, actor: system });
    expect((await row(other)).ownerId).toBeNull();
    expect(await code(() => takeRequest(c.db, { clientId: 9999, actor: as("سلمان") }))).toBe("NOT_FOUND");
  });

  it("is undone or changed by whoever gives requests out", async () => {
    const one = await open("تتنقل بين الموظفين", "سلمان");
    await assignRequest(c.db, { clientId: one, ownerId: id["هيفاء"]!, actor: as("عبدالله") });
    expect((await row(one)).ownerId).toBe(id["هيفاء"]);
    expect(await lastAudit()).toMatchObject({ action: "client.assign", entityId: one, userId: id["عبدالله"], details: { from: id["سلمان"], to: id["هيفاء"] } });
    const before = await audits();
    await assignRequest(c.db, { clientId: one, ownerId: id["هيفاء"]!, actor: as("عبدالله") });
    expect(await audits()).toBe(before);
    await assignRequest(c.db, { clientId: one, ownerId: null, actor: as("عبدالله") });
    expect((await row(one)).ownerId).toBeNull();
    expect(await lastAudit()).toMatchObject({ action: "client.assign", details: { from: id["هيفاء"], to: null } });
    for (const ownerId of [id["راشد"]!, id["فيصل"]!, 9999]) expect(await code(() => assignRequest(c.db, { clientId: one, ownerId, actor: as("عبدالله") })), String(ownerId)).toBe("ASSIGN_REFUSED");
    expect((await row(one)).ownerId).toBeNull();
    expect(await code(() => assignRequest(c.db, { clientId: 9999, ownerId: id["هيفاء"]!, actor: as("عبدالله") }))).toBe("NOT_FOUND");
    // A request that ended can be given too: it is how a person's closed ones are handed on.
    await closeFollow(c.db, { clientId: one, outcome: "lost", reason: "لم يكمل", actor: system, now });
    await assignRequest(c.db, { clientId: one, ownerId: id["منى"]!, actor: as("عبدالله") });
    expect((await row(one)).ownerId).toBe(id["منى"]);
  });
});

describe("what a person kept to their own requests is shown", () => {
  const mine: Record<string, number> = {};
  let fresh: Connection;
  const people: Record<string, number> = {};
  const me = (): Seen => ({ only: people["سلمان"]! });
  const actor = (name: string) => ({ userId: people[name]!, ip: "10.0.0.7" });

  beforeAll(async () => {
    fresh = await testDb();
    for (const [name, role] of [
      ["عبدالله", "admin"],
      ["سلمان", "clerk"],
      ["هيفاء", "clerk"],
    ] as const) {
      const [made] = await fresh.db.insert(users).values({ name, email: `${name}@test.local`, role, passwordHash: "x" }).returning({ id: users.id });
      people[name] = made!.id;
    }
    const add = async (name: string, by: string | null, phone: string | null = null) => (await openRequest(fresh.db, { input: request({ name, phone, said: `أول ما كُتب عن ${name}` }), actor: by ? actor(by) : system, now })).clientId;
    mine.open = await add("معاملتي المفتوحة", "سلمان", "0500000081");
    mine.ended = await add("معاملتي المقفلة", "سلمان");
    mine.free = await add("مفتوحة بلا مسؤول", null, "0500000082");
    mine.freeEnded = await add("مقفلة بلا مسؤول", null);
    mine.hers = await add("معاملة هيفاء", "هيفاء", "0500000083");
    mine.hersEnded = await add("معاملة هيفاء المقفلة", "هيفاء");
    mine.managers = await add("معاملة المدير", "عبدالله");
    await closeFollow(fresh.db, { clientId: mine.ended!, outcome: "won", reason: "صُرف التمويل", actor: actor("سلمان"), now: later(1) });
    await closeFollow(fresh.db, { clientId: mine.freeEnded!, outcome: "lost", reason: "لم يرد", actor: system, now: later(1) });
    await closeFollow(fresh.db, { clientId: mine.hersEnded!, outcome: "lost", reason: "انسحب", actor: actor("هيفاء"), now: later(1) });
    // The office's own files, never followed in the app: one with nobody on it, and one the manager opened.
    const borrower = { fullName: "ملف المكتب", birthYear: 1988, sector: "gov", basicSalary: 9000, totalSalary: 12000, serviceMonths: 120 };
    mine.officeFree = (await startDeal(fresh.db, { borrower, input: defaultDealInput(), actor: system, now })).clientId;
    mine.officeOwn = (await startDeal(fresh.db, { borrower: { ...borrower, fullName: "ملف المدير" }, input: defaultDealInput(), actor: actor("عبدالله"), now })).clientId;
    await addPaperFile(fresh.db, { clientId: mine.hers!, code: "salary_cert", file: { name: "تعريف هيفاء.pdf", bytes: pdf("ملف في معاملة هيفاء") }, actor: actor("هيفاء"), now });
    await addPaperFile(fresh.db, { clientId: mine.officeOwn!, code: "salary_cert", file: { name: "تعريف المكتب.pdf", bytes: pdf("ملف في ملف المكتب") }, actor: actor("عبدالله"), now });
  });
  afterAll(async () => {
    await fresh.close();
  });

  it("lists their own requests and the open ones nobody took", async () => {
    expect((await listFollow(fresh.db, { seen: me() })).map((found) => found.name).sort()).toEqual(["معاملتي المفتوحة", "مفتوحة بلا مسؤول"].sort());
    expect((await listFollow(fresh.db, { ended: true, seen: me() })).map((found) => found.name)).toEqual(["معاملتي المقفلة"]);
    expect(await endedCount(fresh.db, me())).toBe(1);
    // Everyone else in the app sees every request, as they do in the office.
    expect((await listFollow(fresh.db)).length).toBe(4);
    expect((await listFollow(fresh.db, { seen: {} })).length).toBe(4);
    expect((await listFollow(fresh.db, { ended: true })).length).toBe(3);
    expect(await endedCount(fresh.db)).toBe(3);
    expect(await endedCount(fresh.db, {})).toBe(3);
    // Another person kept to their own sees theirs, and the same untaken one.
    expect((await listFollow(fresh.db, { seen: { only: people["هيفاء"]! } })).map((found) => found.name).sort()).toEqual(["معاملة هيفاء", "مفتوحة بلا مسؤول"].sort());
  });

  it("opens only those, and answers for every other as if it were not there", async () => {
    expect((await getFollow(fresh.db, mine.open!, me()))!.name).toBe("معاملتي المفتوحة");
    expect((await getFollow(fresh.db, mine.ended!, me()))!.name).toBe("معاملتي المقفلة");
    expect((await getFollow(fresh.db, mine.free!, me()))!.name).toBe("مفتوحة بلا مسؤول");
    for (const key of ["hers", "hersEnded", "managers", "freeEnded", "officeFree", "officeOwn"]) expect(await getFollow(fresh.db, mine[key]!, me()), key).toBeNull();
    expect(await getFollow(fresh.db, 9999, me())).toBeNull();
    // The same files are all there for someone who sees everything.
    for (const key of Object.keys(mine)) expect(await getFollow(fresh.db, mine[key]!), key).not.toBeNull();
  });

  it("changes nothing on a request that is not theirs", async () => {
    const snapshot = async () => ({
      files: await fresh.db.select().from(clients).orderBy(asc(clients.id)),
      lines: (await fresh.db.select({ id: notes.id }).from(notes)).length,
      papers: (await fresh.db.select({ id: documentFiles.id }).from(documentFiles)).length,
      audits: (await fresh.db.select({ id: auditLog.id }).from(auditLog)).length,
    });
    const before = await snapshot();
    const by = actor("سلمان");
    for (const key of ["hers", "hersEnded", "managers", "freeEnded", "officeFree", "officeOwn"]) {
      const clientId = mine[key]!;
      expect(await code(() => logFollow(fresh.db, { clientId, input: step({ said: "كلمة ليست له" }), actor: by, now, seen: me() })), key).toBe("NOT_FOUND");
      expect(await code(() => logFollow(fresh.db, { clientId, input: step({ toBroker: "كلمة ليست له" }), actor: by, now, seen: me() })), key).toBe("NOT_FOUND");
      expect(await code(() => closeFollow(fresh.db, { clientId, outcome: "lost", reason: "إقفال ليس له", actor: by, now, seen: me() })), key).toBe("NOT_FOUND");
      expect(await code(() => reopenFollow(fresh.db, { clientId, actor: by, now, seen: me() })), key).toBe("NOT_FOUND");
      expect(await code(() => takeRequest(fresh.db, { clientId, actor: by, seen: me() })), key).toBe("NOT_FOUND");
      expect(await code(() => addFollowFile(fresh.db, { clientId, file: { name: "ليس له.pdf", bytes: pdf("ليس له") }, actor: by, now, seen: me() })), key).toBe("NOT_FOUND");
    }
    expect(await snapshot()).toEqual(before);
  });

  it("opens the files of their own requests, and no file of anyone else's", async () => {
    await addFollowFile(fresh.db, { clientId: mine.open!, file: { name: "هوية العميل.pdf", bytes: pdf("ملف في معاملتي") }, actor: actor("سلمان"), now, seen: me() });
    await addFollowFile(fresh.db, { clientId: mine.free!, file: { name: "صك.pdf", bytes: pdf("ملف في معاملة بلا مسؤول") }, actor: actor("عبدالله"), now });
    const fileOf = async (clientId: number) => (await getFollow(fresh.db, clientId))!.files[0]!;
    const own = await fileOf(mine.open!);
    expect(own.name).toBe("هوية العميل.pdf");
    expect((await fresh.db.select().from(auditLog).orderBy(desc(auditLog.id)).limit(2)).map((line) => [line.action, line.details])).toContainEqual(["doc.upload", expect.objectContaining({ paper: INBOX_PAPER, fileId: own.id })]);

    const opened = await openFollowFile(fresh.db, { fileId: own.id, actor: actor("سلمان"), seen: me() });
    expect(opened).toMatchObject({ clientId: mine.open, name: "هوية العميل.pdf", kind: "pdf" });
    expect(new TextDecoder().decode(opened!.bytes)).toContain("ملف في معاملتي");
    // Every opening is written down, with who opened it.
    expect((await fresh.db.select().from(auditLog).orderBy(desc(auditLog.id)).limit(1))[0]).toMatchObject({ action: "doc.open", entity: "client", entityId: mine.open, userId: people["سلمان"], details: { paper: INBOX_PAPER, fileId: own.id } });
    expect((await openFollowFile(fresh.db, { fileId: (await fileOf(mine.free!)).id, actor: actor("سلمان"), seen: me() }))!.name).toBe("صك.pdf");

    const before = (await fresh.db.select({ id: auditLog.id }).from(auditLog)).length;
    for (const key of ["hers", "officeOwn"]) expect(await openFollowFile(fresh.db, { fileId: (await fileOf(mine[key]!)).id, actor: actor("سلمان"), seen: me() }), key).toBeNull();
    expect(await openFollowFile(fresh.db, { fileId: 9999, actor: actor("سلمان"), seen: me() })).toBeNull();
    // A file that was not opened is not written down as opened.
    expect((await fresh.db.select({ id: auditLog.id }).from(auditLog)).length).toBe(before);
    // Someone who sees everything opens them all.
    expect((await openFollowFile(fresh.db, { fileId: (await fileOf(mine.hers!)).id, actor: actor("عبدالله") }))!.name).toBe("تعريف هيفاء.pdf");
  });

  it("follows who a request is with from one moment to the next", async () => {
    // Given away, it is out of sight at once. Given to them, it is in sight.
    await assignRequest(fresh.db, { clientId: mine.open!, ownerId: people["هيفاء"]!, actor: actor("عبدالله") });
    expect(await getFollow(fresh.db, mine.open!, me())).toBeNull();
    expect(await code(() => logFollow(fresh.db, { clientId: mine.open!, input: step({ said: "ما زلت أتابعها" }), actor: actor("سلمان"), now, seen: me() }))).toBe("NOT_FOUND");
    await assignRequest(fresh.db, { clientId: mine.managers!, ownerId: people["سلمان"]!, actor: actor("عبدالله") });
    expect((await getFollow(fresh.db, mine.managers!, me()))!.name).toBe("معاملة المدير");
    // Taken by someone else, the untaken one is theirs alone.
    await takeRequest(fresh.db, { clientId: mine.free!, actor: actor("هيفاء"), seen: { only: people["هيفاء"]! } });
    expect(await getFollow(fresh.db, mine.free!, me())).toBeNull();
    expect((await listFollow(fresh.db, { seen: me() })).map((found) => found.name)).toEqual(["معاملة المدير"]);
    // Put back with nobody, anyone may pick it up again.
    await assignRequest(fresh.db, { clientId: mine.free!, ownerId: null, actor: actor("عبدالله") });
    expect((await listFollow(fresh.db, { seen: me() })).map((found) => found.name).sort()).toEqual(["معاملة المدير", "مفتوحة بلا مسؤول"].sort());
    await logFollow(fresh.db, { clientId: mine.free!, input: step({ said: "اتصلت به وسأتابعه." }), actor: actor("سلمان"), now: later(5), seen: me() });
    expect((await fresh.db.select().from(clients).where(eq(clients.id, mine.free!)))[0]!.ownerId).toBe(people["سلمان"]);
    expect(await getFollow(fresh.db, mine.free!, { only: people["هيفاء"]! })).toBeNull();
  });
});

describe("a closed request its broker wrote on again", () => {
  it("is shown to the person it is with, and to those who see every request, and to nobody else", async () => {
    const made = await createBroker(c.db, { name: "وسيط يسأل من جديد", phone: "0500000092", actor: as("عبدالله"), secret: "a-secret-for-tests-only", now });
    const broker = { id: made.id, name: "وسيط يسأل من جديد" };
    const one = (await brokerSubmit(c.db, { broker, input: { name: "عميل يعود", phone: null, city: null, kind: null, amount: null, said: "يطلب تمويلاً." }, now })).clientId;
    // Closing a request nobody took makes it the closer's own.
    await closeFollow(c.db, { clientId: one, outcome: "lost", reason: "لم يكتمل الملف.", actor: as("سلمان"), now: later(1), seen: only("سلمان") });
    expect(await listAskedAgain(c.db)).toEqual([]);
    await brokerSay(c.db, { broker, clientId: one, text: "اكتمل ملفه الآن.", now: later(2) });
    const names = async (seen?: Seen) => (await listAskedAgain(c.db, seen)).map((found) => found.name);
    expect(await names()).toEqual(["عميل يعود"]);
    expect(await names({})).toEqual(["عميل يعود"]);
    expect(await names(only("سلمان"))).toEqual(["عميل يعود"]);
    expect(await names(only("هيفاء"))).toEqual([]);
    // The answer, with the request left closed, is theirs to give and nobody else's.
    expect(await code(() => logFollow(c.db, { clientId: one, input: step({ toBroker: "ليس لك." }), actor: as("هيفاء"), now: later(3), seen: only("هيفاء") }))).toBe("NOT_FOUND");
    await logFollow(c.db, { clientId: one, input: step({ toBroker: "نراجعه ونعود إليك." }), actor: as("سلمان"), now: later(3), seen: only("سلمان") });
    expect(await names()).toEqual([]);
    expect(await row(one)).toMatchObject({ followState: "lost", ownerId: id["سلمان"] });
    expect(await said(one)).toEqual(["from_broker: يطلب تمويلاً.", "status: لم يكتمل الملف.", "from_broker: اكتمل ملفه الآن.", "to_broker: نراجعه ونعود إليك."]);
  });
});

describe("what was said stays where it was said", () => {
  it("keeps the lines of a request when it changes hands", async () => {
    const one = await open("معاملة لها سجل", "سلمان");
    await logFollow(c.db, { clientId: one, input: step({ said: "اتصلت به." }), actor: as("سلمان"), now: later(1) });
    await assignRequest(c.db, { clientId: one, ownerId: id["هيفاء"]!, actor: as("عبدالله") });
    await logFollow(c.db, { clientId: one, input: step({ said: "أكملت معه." }), actor: as("هيفاء"), now: later(2), seen: only("هيفاء") });
    expect(await said(one)).toEqual(["follow: اتصلت به.", "follow: أكملت معه."]);
    expect((await getFollow(c.db, one, only("هيفاء")))!.lines.map((line) => [line.body, line.by])).toEqual([
      ["أكملت معه.", "هيفاء"],
      ["اتصلت به.", "سلمان"],
    ]);
  });
});

import { desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultDealInput } from "@/domain/deal";
import { addDays, groupOf } from "@/domain/follow";
import { getClientCard } from "@/server/clients/directory";
import type { Connection } from "@/server/db/client";
import { auditLog, clients, notes } from "@/server/db/schema";
import { rejectDeal, reopenDeal, startDeal, startDealFor } from "@/server/deals/service";
import { seedDemoFollow } from "@/server/demo/follow";
import { seedDemo } from "@/server/demo/seed";
import { closeFollow, endedCount, getFollow, listFollow, logFollow, openRequest, reopenFollow, todayIn } from "@/server/follow/service";
import { testDb } from "../helpers/db";

let c: Connection;
// A Wednesday morning in Riyadh.
const now = new Date("2026-12-30T07:00:00Z");
const today = "2026-12-30";
const actor = { userId: null, ip: "10.0.0.7" };

beforeAll(async () => {
  c = await testDb();
});
afterAll(async () => {
  await c.close();
});

const code = async (run: () => Promise<unknown>) => run().then(() => "ok", (error) => error.code ?? String(error));
const params = async (run: () => Promise<unknown>) => run().then(() => null, (error) => error.params);
const row = async (id: number) => (await c.db.select().from(clients).where(eq(clients.id, id)))[0]!;
const said = async (id: number) => (await c.db.select().from(notes).where(eq(notes.clientId, id)).orderBy(desc(notes.id))).map((note) => `${note.kind}: ${note.body}`);
const lastAudit = async () => (await c.db.select().from(auditLog).orderBy(desc(auditLog.id)).limit(1))[0]!;
const request = (over: Record<string, unknown> = {}) => ({ name: "خالد", phone: null, city: null, kind: null, amount: null, source: null, said: null, nextStep: null, due: null, ...over });
const step = (over: Record<string, unknown> = {}) => ({ event: null, eventSaid: null, said: null, state: null, nextStep: null, due: null, ...over });
const open = async (over: Record<string, unknown> = {}, at = now) => (await openRequest(c.db, { input: request(over), actor, now: at })).clientId;

describe("the day in Riyadh", () => {
  it("turns at midnight there, three hours before it does in London", () => {
    expect(todayIn(new Date("2026-12-30T20:59:00Z"))).toBe("2026-12-30");
    expect(todayIn(new Date("2026-12-30T21:00:00Z"))).toBe("2026-12-31");
    expect(todayIn(now)).toBe(today);
  });
});

describe("a request that just arrived", () => {
  it("opens a file with what is known and nothing guessed", async () => {
    const opened = await openRequest(c.db, {
      input: request({ name: "  خالد   العتيبي ", phone: "050 000 0031", city: "مكة", kind: "mortgage", amount: 800_000, source: "وسيط", said: "أرسل صك الأرض.", nextStep: "التواصل مع العميل", due: "2026-12-31" }),
      actor,
      now,
    });
    expect(opened.fileNo).toBe("C-001");
    expect(await row(opened.clientId)).toMatchObject({
      fullName: "خالد العتيبي",
      phone: "966500000031",
      city: "مكة",
      source: "وسيط",
      requestedAmount: 800_000,
      followKind: "mortgage",
      followState: "new",
      nextStep: "التواصل مع العميل",
      nextStepDue: "2026-12-31",
      // Nobody said a salary or an age, so none is written.
      birthYear: null,
      basicSalary: null,
      totalSalary: null,
      serviceMonths: null,
    });
    expect(await said(opened.clientId)).toEqual(["follow: أرسل صك الأرض."]);
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entity: "client", entityId: opened.clientId, ip: "10.0.0.7", details: { to: "new", opened: true } });
    const created = await c.db.select().from(auditLog).where(eq(auditLog.action, "client.create"));
    expect(created).toHaveLength(1);
  });

  it("needs a name only, and writes no line when nothing was said", async () => {
    const id = await open({ name: "صاحب أرض جدة" });
    expect(await row(id)).toMatchObject({ fileNo: "C-002", phone: null, followKind: null, followState: "new", nextStep: null, nextStepDue: null, requestedAmount: null });
    expect(await said(id)).toEqual([]);
  });

  it("is refused without a name, with a number that is not one, or one another file holds", async () => {
    const count = async () => (await c.db.select({ id: clients.id }).from(clients)).length;
    const before = await count();
    expect(await code(() => open({ name: " " }))).toBe("INVALID_INPUT");
    expect(await code(() => open({ name: "س" }))).toBe("INVALID_INPUT");
    expect(await code(() => open({ kind: "villa" }))).toBe("INVALID_INPUT");
    expect(await code(() => open({ amount: -5 }))).toBe("INVALID_INPUT");
    expect(await code(() => open({ phone: "123" }))).toBe("BAD_PHONE");
    expect(await code(() => open({ phone: "0500000031" }))).toBe("PHONE_TAKEN");
    expect(await params(() => open({ phone: "+966 50 000 0031" }))).toEqual({ fileNo: "C-001" });
    expect(await count()).toBe(before);
  });

  it("takes a day from today on, and no other", async () => {
    expect(await code(() => open({ name: "أمس", due: "2026-12-29" }))).toBe("FOLLOW_DAY");
    expect(await code(() => open({ name: "ليس يوماً", due: "2026-02-31" }))).toBe("FOLLOW_DAY");
    expect(await code(() => open({ name: "ليس يوماً", due: "غداً" }))).toBe("FOLLOW_DAY");
    const id = await open({ name: "اليوم", due: today });
    expect((await row(id)).nextStepDue).toBe(today);
  });
});

describe("a follow-up", () => {
  let id: number;
  beforeAll(async () => {
    id = await open({ name: "منيرة", phone: "0500000032", said: "تريد سداد تعثرها." });
  });

  it("writes what happened, where it leaves the request, and what comes next", async () => {
    const at = new Date("2026-12-30T09:00:00Z");
    await logFollow(c.db, { clientId: id, input: step({ event: "asked_docs", eventSaid: "طلبنا منها المستندات.", said: "  تقرير سمة   وتعريف الراتب. ", nextStep: "متابعة وصول المستندات", due: "2027-01-03" }), actor, now: at });
    expect(await row(id)).toMatchObject({ followState: "waiting_docs", nextStep: "متابعة وصول المستندات", nextStepDue: "2027-01-03", updatedAt: at });
    expect((await said(id))[0]).toBe("follow: طلبنا منها المستندات. تقرير سمة وتعريف الراتب.");
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entityId: id, details: { from: "new", to: "waiting_docs", event: "asked_docs" } });
    // The log says where the request went, and nothing of what was said about a person.
    expect(JSON.stringify((await lastAudit()).details)).not.toContain("سمة");
  });

  it("keeps the state it has when only a word was written, and takes the one the person chose over the event's", async () => {
    await logFollow(c.db, { clientId: id, input: step({ said: "اتصلت وقالت بعد الأحد." }), actor, now });
    expect(await row(id)).toMatchObject({ followState: "waiting_docs", nextStep: null, nextStepDue: null });
    await logFollow(c.db, { clientId: id, input: step({ event: "no_answer", eventSaid: "تواصلنا معها ولم ترد.", state: "studying" }), actor, now });
    expect((await row(id)).followState).toBe("studying");
    expect((await said(id))[0]).toBe("follow: تواصلنا معها ولم ترد.");
  });

  it("is refused with nothing to say, a day that passed, or a file that is not there", async () => {
    const before = (await said(id)).length;
    expect(await code(() => logFollow(c.db, { clientId: id, input: step(), actor, now }))).toBe("FOLLOW_EMPTY");
    expect(await code(() => logFollow(c.db, { clientId: id, input: step({ said: "   " }), actor, now }))).toBe("FOLLOW_EMPTY");
    // The words of an event count only with the event itself.
    expect(await code(() => logFollow(c.db, { clientId: id, input: step({ eventSaid: "لم يرد." }), actor, now }))).toBe("FOLLOW_EMPTY");
    expect(await code(() => logFollow(c.db, { clientId: id, input: step({ said: "اتصلنا", due: "2026-12-01" }), actor, now }))).toBe("FOLLOW_DAY");
    expect(await code(() => logFollow(c.db, { clientId: id, input: step({ said: "اتصلنا", state: "won" }), actor, now }))).toBe("INVALID_INPUT");
    expect(await code(() => logFollow(c.db, { clientId: 9999, input: step({ said: "اتصلنا" }), actor, now }))).toBe("NOT_FOUND");
    expect((await said(id)).length).toBe(before);
  });

  it("starts the follow-up of a file that was never followed", async () => {
    const borrower = { fullName: "تركي", birthYear: 1988, sector: "gov", basicSalary: 9000, totalSalary: 12000, serviceMonths: 120 };
    const opened = await startDeal(c.db, { borrower, input: defaultDealInput(), actor, now });
    expect((await row(opened.clientId)).followState).toBeNull();
    const card = await getFollow(c.db, opened.clientId);
    expect(card).toMatchObject({ fresh: true, state: "new", dealId: opened.dealId, lines: [] });
    expect((await listFollow(c.db)).map((found) => found.id)).not.toContain(opened.clientId);
    await logFollow(c.db, { clientId: opened.clientId, input: step({ said: "ننتظر تقييم العقار.", due: today }), actor, now });
    expect(await getFollow(c.db, opened.clientId)).toMatchObject({ fresh: false, state: "new", due: today, last: "ننتظر تقييم العقار." });
    expect((await listFollow(c.db)).map((found) => found.id)).toContain(opened.clientId);
  });
});

describe("the list", () => {
  it("is in the order it is worked through, each request with its own last word", async () => {
    const fresh = await testDb();
    try {
      const add = async (name: string, due: string | null, word: string) => {
        const id = (await openRequest(fresh.db, { input: request({ name, said: `أول ما كُتب عن ${name}` }), actor, now: new Date("2026-12-20T07:00:00Z") })).clientId;
        await logFollow(fresh.db, { clientId: id, input: step({ said: word }), actor, now });
        // A day that has passed is how a list left alone looks. It cannot be asked for, so it is written directly.
        await fresh.db.update(clients).set({ nextStepDue: due }).where(eq(clients.id, id));
        return id;
      };
      await add("بلا موعد", null, "كلمة بلا موعد");
      await add("قادمة", "2027-01-03", "كلمة القادمة");
      await add("اليوم", today, "كلمة اليوم");
      await add("متأخرة", "2026-12-27", "كلمة المتأخرة");
      await add("أشد تأخراً", "2026-12-21", "كلمة الأشد");
      const rows = await listFollow(fresh.db);
      expect(rows.map((found) => found.name)).toEqual(["أشد تأخراً", "متأخرة", "اليوم", "قادمة", "بلا موعد"]);
      expect(rows.map((found) => groupOf(found.due, today))).toEqual(["late", "late", "today", "ahead", "undated"]);
      // Each one says what was last written on its own file, and not on another's.
      expect(rows.map((found) => found.last)).toEqual(["كلمة الأشد", "كلمة المتأخرة", "كلمة اليوم", "كلمة القادمة", "كلمة بلا موعد"]);
      expect(await listFollow(fresh.db, { ended: true })).toEqual([]);
      expect(await endedCount(fresh.db)).toBe(0);
    } finally {
      await fresh.close();
    }
  });

  it("gives a request with everything a screen shows of it", async () => {
    const id = await open({ name: "مؤسسة الواحة", phone: "0500000033", city: "الرياض", kind: "vat", amount: 1_500_000, source: "وسيط", said: "تطلب تمويل الضريبة.", nextStep: "دراسة الطلب", due: "2026-12-31" });
    const found = (await listFollow(c.db)).find((one) => one.id === id);
    expect(found).toMatchObject({ name: "مؤسسة الواحة", phone: "966500000033", city: "الرياض", kind: "vat", amount: 1_500_000, source: "وسيط", state: "new", nextStep: "دراسة الطلب", due: "2026-12-31", last: "تطلب تمويل الضريبة." });
    const card = await getFollow(c.db, id);
    expect(card).toMatchObject({ fresh: false, dealId: null, last: "تطلب تمويل الضريبة." });
    expect(card!.lines.map((line) => [line.kind, line.body])).toEqual([["follow", "تطلب تمويل الضريبة."]]);
    expect(await getFollow(c.db, 9999)).toBeNull();
    // The file the rest of the office opens holds the same lines.
    expect((await getClientCard(c.db, id))!.notes.map((note) => note.body)).toEqual(["تطلب تمويل الضريبة."]);
  });
});

describe("closing a request", () => {
  it("takes the outcome and a word why, and takes it off the list", async () => {
    const id = await open({ name: "ياسر", nextStep: "الاتصال به", due: "2026-12-31" });
    expect(await code(() => closeFollow(c.db, { clientId: id, outcome: "lost", reason: " لا ", actor, now }))).toBe("REASON_EMPTY");
    expect(await code(() => closeFollow(c.db, { clientId: 9999, outcome: "lost", reason: "العميل لم يرد", actor, now }))).toBe("NOT_FOUND");
    const before = await endedCount(c.db);
    await closeFollow(c.db, { clientId: id, outcome: "lost", reason: "  العميل   لم يرد ", actor, now });
    expect(await row(id)).toMatchObject({ followState: "lost", nextStep: null, nextStepDue: null });
    expect((await said(id))[0]).toBe("status: العميل لم يرد");
    expect(await lastAudit()).toMatchObject({ action: "client.follow", entityId: id, details: { from: "new", to: "lost" } });
    expect((await listFollow(c.db)).map((found) => found.id)).not.toContain(id);
    expect((await listFollow(c.db, { ended: true }))[0]).toMatchObject({ id, state: "lost", last: "العميل لم يرد" });
    expect(await endedCount(c.db)).toBe(before + 1);
    // Closing it again the same way changes nothing and writes nothing.
    const lines = (await said(id)).length;
    await closeFollow(c.db, { clientId: id, outcome: "lost", reason: "العميل لم يرد", actor, now });
    expect((await said(id)).length).toBe(lines);
    // A closed request takes no follow-up until it is opened again.
    expect(await code(() => logFollow(c.db, { clientId: id, input: step({ said: "اتصل بنا" }), actor, now }))).toBe("FOLLOW_ENDED");
  });

  it("opens again as a new request, with a line that says so", async () => {
    const id = await open({ name: "عبير" });
    await closeFollow(c.db, { clientId: id, outcome: "won", reason: "صُرف التمويل", actor, now });
    expect((await row(id)).followState).toBe("won");
    await reopenFollow(c.db, { clientId: id, actor, now });
    expect((await row(id)).followState).toBe("new");
    expect((await said(id))[0]).toBe("status: أُعيد فتح المعاملة.");
    expect(await lastAudit()).toMatchObject({ action: "client.follow", details: { from: "won", to: "new" } });
    // Opening an open one again changes nothing.
    const lines = (await said(id)).length;
    await reopenFollow(c.db, { clientId: id, actor, now });
    expect((await said(id)).length).toBe(lines);
    expect(await code(() => reopenFollow(c.db, { clientId: 9999, actor, now }))).toBe("NOT_FOUND");
  });

  it("is left to the deal when the file has one in progress", async () => {
    const id = await open({ name: "سلطان" });
    const facts = { fullName: "سلطان", birthYear: 1985, sector: "gov", basicSalary: 10000, totalSalary: 14000, serviceMonths: 150 };
    const opened = await startDealFor(c.db, { clientId: id, borrower: facts, input: defaultDealInput(), actor, now });
    expect(await getFollow(c.db, id)).toMatchObject({ dealId: opened.dealId, state: "new" });
    expect(await code(() => closeFollow(c.db, { clientId: id, outcome: "lost", reason: "العميل انسحب", actor, now }))).toBe("FOLLOW_DEAL");
    expect((await row(id)).followState).toBe("new");

    // Rejecting the file from the deal ends the follow-up with it, and putting it back under study follows it again.
    await rejectDeal(c.db, { clientId: id, reason: "الصفقة لا تُغلق", actor, now });
    expect(await row(id)).toMatchObject({ followState: "lost", status: "rejected" });
    expect((await listFollow(c.db, { ended: true })).map((found) => found.id)).toContain(id);
    await reopenDeal(c.db, { clientId: id, note: "وصل تقييم أعلى", actor, now });
    expect(await row(id)).toMatchObject({ followState: "new", status: "study" });
  });

  it("leaves a file that was never followed out of it, whatever happens to its deal", async () => {
    const borrower = { fullName: "ماجد", birthYear: 1984, sector: "gov", basicSalary: 12000, totalSalary: 16500, serviceMonths: 200 };
    const opened = await startDeal(c.db, { borrower, input: defaultDealInput(), actor, now });
    await rejectDeal(c.db, { clientId: opened.clientId, reason: "الصفقة لا تُغلق", actor, now });
    expect((await row(opened.clientId)).followState).toBeNull();
    await reopenDeal(c.db, { clientId: opened.clientId, note: "أعيدت للدراسة", actor, now });
    expect((await row(opened.clientId)).followState).toBeNull();
    expect((await listFollow(c.db, { ended: true })).map((found) => found.id)).not.toContain(opened.clientId);
  });
});

describe("the demonstration's requests", () => {
  it("show every state of the list, with invented people and numbers that reach nobody", async () => {
    const demo = await testDb();
    try {
      await seedDemo(demo.db, now);
      const before = (await demo.db.select({ id: clients.id }).from(clients)).length;
      await seedDemoFollow(demo.db, now);
      const rows = await listFollow(demo.db);
      expect(rows.map((found) => [found.name, groupOf(found.due, today)])).toEqual([
        ["خالد", "late"],
        ["منيرة", "today"],
        ["مؤسسة الواحة للتجارة", "ahead"],
        ["تركي", "ahead"],
        ["سارة", "ahead"],
        ["هند", "undated"],
        ["عبير", "undated"],
      ]);
      expect(rows[0]).toMatchObject({ due: addDays(today, -2), state: "waiting_reply", nextStep: "إعادة الاتصال", last: "تواصلنا معه ولم يرد." });
      expect(rows.find((found) => found.name === "تركي")!.due).toBe("2027-01-03");
      for (const found of rows) expect(found.phone ?? "9665000000", found.name).toMatch(/^9665000000/);
      const ended = await listFollow(demo.db, { ended: true });
      expect(ended.map((found) => [found.name, found.state, found.last])).toEqual([["ياسر", "lost", "لم يرد بعد ثلاث محاولات."]]);
      expect(rows.find((found) => found.name === "سارة")!.due).toBe("2027-01-06");
      // Eight files more than the demonstration had, and none of them took a deal's file.
      expect((await demo.db.select({ id: clients.id }).from(clients)).length).toBe(before + 8);
    } finally {
      await demo.close();
    }
  });
});

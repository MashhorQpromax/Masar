import "server-only";
import { addDays, followDay } from "@/domain/follow";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { clients } from "../db/schema";
import { closeFollow, logFollow, openRequest, todayIn } from "../follow/service";
import { SYSTEM } from "../shared/actor";

const DAY = 86_400_000;

/**
 * Invented requests for the follow-up app of a build without a database: one late, one for today,
 * some ahead, one with no day, and one closed. Six stay open, which is where the list starts to offer a search. Nobody here is a real person and no number reaches anyone.
 */
export async function seedDemoFollow(db: Db, now: Date): Promise<void> {
  const today = todayIn(now);
  const ago = (days: number, hours = 0) => new Date(now.getTime() - days * DAY - hours * 3_600_000);
  const open = async (input: Record<string, unknown>, daysAgo: number) =>
    (await openRequest(db, { input: { phone: null, city: null, kind: null, amount: null, source: null, said: null, nextStep: null, due: null, ...input }, actor: SYSTEM, now: ago(daysAgo) })).clientId;
  const step = (clientId: number, input: Record<string, unknown>, at: Date) =>
    logFollow(db, { clientId, input: { event: null, eventSaid: null, said: null, state: null, nextStep: null, due: null, ...input }, actor: SYSTEM, now: at });

  const khalid = await open({ name: "خالد", phone: "0500000031", city: "مكة", kind: "mortgage", amount: 800_000, source: "وسيط", said: "أرسل صك الأرض ويطلب تمويلاً عليها لسنة ونصف." }, 3);
  await step(khalid, { event: "no_answer", eventSaid: "تواصلنا معه ولم يرد.", nextStep: "إعادة الاتصال", due: today }, ago(1, 3));

  const munira = await open({ name: "منيرة", phone: "0500000032", city: "جدة", kind: "settle", amount: 420_000, said: "عليها تعثر لشركة تمويل وتريد سداده ثم تمويلاً جديداً." }, 6);
  await step(munira, { event: "asked_docs", eventSaid: "طلبنا منها المستندات.", said: "تقرير سمة وتعريف الراتب.", nextStep: "متابعة وصول المستندات", due: today }, ago(2));

  const waha = await open({ name: "مؤسسة الواحة للتجارة", phone: "0500000033", city: "الرياض", kind: "vat", amount: 1_500_000, source: "وسيط", said: "تطلب تمويل ضريبة القيمة المضافة عن الربع الأخير." }, 2);
  await step(waha, { event: "got_docs", eventSaid: "وصلت المستندات.", said: "السجل التجاري وكشوف الحساب.", nextStep: "دراسة الطلب", due: followDay(today, 1) }, ago(0, 5));

  const turki = await open({ name: "تركي", phone: "0500000034", city: "الدمام", kind: "personal", amount: 250_000, said: "موظف حكومي يسأل عن أعلى تمويل شخصي." }, 5);
  await step(turki, { event: "promised", eventSaid: "رد ووعد بالرجوع إلينا.", nextStep: "متابعة رده", due: followDay(today, 3) }, ago(1));

  const sara = await open({ name: "سارة", phone: "0500000035", city: "المدينة المنورة", kind: "mortgage", amount: 650_000, said: "تسأل عن تمويل عقاري لشقة جاهزة." }, 4);
  await step(sara, { event: "asked_docs", eventSaid: "طلبنا منها المستندات.", nextStep: "متابعة وصول المستندات", due: followDay(today, 7) }, ago(1, 6));

  await open({ name: "عبير", city: "الرياض", kind: "asset", amount: 2_000_000, source: "وسيط", said: "تمويل بضمان أصل. لم يصل رقمها بعد.", nextStep: "طلب رقم التواصل من الوسيط" }, 1);

  const yasir = await open({ name: "ياسر", phone: "0500000036", city: "أبها", kind: "personal", amount: 90_000, said: "يسأل عن تمويل شخصي." }, 20);
  await closeFollow(db, { clientId: yasir, outcome: "lost", reason: "لم يرد بعد ثلاث محاولات.", actor: SYSTEM, now: ago(8) });

  // One of the open ones was due before today, as a list that was left for a day looks.
  await db.update(clients).set({ nextStepDue: addDays(today, -2) }).where(eq(clients.id, khalid));
}

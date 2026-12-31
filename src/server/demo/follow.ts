import "server-only";
import { addDays, followDay } from "@/domain/follow";
import { eq } from "drizzle-orm";
import { DECOY_HASH } from "../auth/password";
import { brokerFile, brokerSay, brokerSubmit } from "../brokers/portal";
import { createBroker } from "../brokers/service";
import type { Db } from "../db/client";
import { brokers, clients, users } from "../db/schema";
import { assignRequest, closeFollow, logFollow, openRequest, todayIn } from "../follow/service";
import { DEMO_LINK_SECRET } from "../messages/links";
import { SYSTEM } from "../shared/actor";
import { madeUpPdf } from "./seed";

const DAY = 86_400_000;

/**
 * Invented requests for the follow-up app of a build without a database: one late, one for today,
 * some ahead, one with no day, one a broker just sent in, and one closed. Seven stay open, which is
 * past where the list starts to offer a search. Some are in the hands of the made-up office's
 * people and some wait to be taken; some came through its made-up brokers. Two of those have an
 * account and one was only just invited, with an invitation that is the same on every copy of the
 * demo. Nobody here is a real person, no number reaches anyone, and nobody can sign in as any of them.
 */
export async function seedDemoFollow(db: Db, now: Date): Promise<void> {
  const today = todayIn(now);
  const ago = (days: number, hours = 0) => new Date(now.getTime() - days * DAY - hours * 3_600_000);
  const open = async (input: Record<string, unknown>, daysAgo: number, brokerId: number | null = null) =>
    (await openRequest(db, { input: { phone: null, city: null, kind: null, amount: null, source: null, said: null, nextStep: null, due: null, ...input }, actor: SYSTEM, now: ago(daysAgo), brokerId })).clientId;
  const step = (clientId: number, input: Record<string, unknown>, at: Date) =>
    logFollow(db, { clientId, input: { event: null, eventSaid: null, said: null, toBroker: null, state: null, nextStep: null, due: null, ...input }, actor: SYSTEM, now: at });
  const tell = (clientId: number, toBroker: string, at: Date) => step(clientId, { toBroker }, at);

  const fahad = await createBroker(db, { name: "أبو فهد", phone: "0500000041", actor: SYSTEM, secret: DEMO_LINK_SECRET, seed: "demo-broker-1", now: ago(40) });
  const madar = await createBroker(db, { name: "مكتب المدار", phone: "0500000042", actor: SYSTEM, secret: DEMO_LINK_SECRET, seed: "demo-broker-2", now: ago(25) });
  // One the office added an hour ago: their invitation waits, as a manager finds a new broker's.
  await createBroker(db, { name: "مكتب الأفق", phone: "0500000043", actor: SYSTEM, secret: DEMO_LINK_SECRET, seed: "demo-broker-3", now: ago(0, 1) });
  const abuFahad = { id: fahad.id, name: "أبو فهد" };
  const alMadar = { id: madar.id, name: "مكتب المدار" };
  // The first two took their invitations long ago. The password each holds is one nobody knows, so no one signs in as them.
  const joined = async (id: number, seenAt: Date) =>
    db.update(brokers).set({ passwordHash: DECOY_HASH, inviteSeed: null, inviteHash: null, inviteExpiresAt: null, lastLoginAt: seenAt, lastSeenAt: seenAt }).where(eq(brokers.id, id));
  await joined(fahad.id, ago(0, 5));
  await joined(madar.id, ago(0, 3));

  const bandar = await open({ name: "بندر", phone: "0500000031", city: "مكة", kind: "mortgage", amount: 800_000, said: "أرسل صك الأرض ويطلب تمويلاً عليها لسنة ونصف." }, 3, fahad.id);
  await tell(bandar, "نحتاج صورة الصك بعد تحديثه لنبدأ.", ago(2, 20));
  await brokerFile(db, { broker: abuFahad, clientId: bandar, file: { name: "صك الأرض.pdf", bytes: madeUpPdf("broker 1") }, now: ago(2, 2) });
  await brokerSay(db, { broker: abuFahad, clientId: bandar, text: "أرفقت الصك المحدث. العميل جاهز للتواصل.", now: ago(2, 2) });
  await step(bandar, { event: "no_answer", eventSaid: "تواصلنا معه ولم يرد.", toBroker: "وصل الصك. اتصلنا بالعميل ولم يرد، ونعاود الاتصال.", nextStep: "إعادة الاتصال", due: today }, ago(1, 3));

  const munira = await open({ name: "منيرة", phone: "0500000032", city: "جدة", kind: "settle", amount: 420_000, said: "عليها تعثر لشركة تمويل وتريد سداده ثم تمويلاً جديداً." }, 6);
  await step(munira, { event: "asked_docs", eventSaid: "طلبنا منها المستندات.", said: "تقرير سمة وتعريف الراتب.", nextStep: "متابعة وصول المستندات", due: today }, ago(2));

  const waha = await open({ name: "مؤسسة الواحة للتجارة", phone: "0500000033", city: "الرياض", kind: "vat", amount: 1_500_000, said: "تطلب تمويل ضريبة القيمة المضافة عن الربع الأخير." }, 2, madar.id);
  await step(waha, { event: "got_docs", eventSaid: "وصلت المستندات.", said: "السجل التجاري وكشوف الحساب.", toBroker: "اكتملت المستندات وبدأنا الدراسة.", nextStep: "دراسة الطلب", due: followDay(today, 1) }, ago(0, 5));

  const turki = await open({ name: "تركي", phone: "0500000034", city: "الدمام", kind: "personal", amount: 250_000, said: "موظف حكومي يسأل عن أعلى تمويل شخصي." }, 5);
  await step(turki, { event: "promised", eventSaid: "رد ووعد بالرجوع إلينا.", nextStep: "متابعة رده", due: followDay(today, 3) }, ago(1));

  const sara = await open({ name: "سارة", phone: "0500000035", city: "المدينة المنورة", kind: "mortgage", amount: 650_000, said: "تسأل عن تمويل عقاري لشقة جاهزة." }, 4, fahad.id);
  await step(sara, { event: "asked_docs", eventSaid: "طلبنا منها المستندات.", toBroker: "نحتاج تعريف الراتب وكشف حساب آخر ثلاثة أشهر.", nextStep: "متابعة وصول المستندات", due: followDay(today, 7) }, ago(1, 6));

  await open({ name: "عبير", city: "الرياض", kind: "asset", amount: 2_000_000, said: "تمويل بضمان أصل. لم يصل رقمها بعد.", nextStep: "طلب رقم التواصل من الوسيط" }, 1, fahad.id);

  const yasir = await open({ name: "ياسر", phone: "0500000036", city: "أبها", kind: "personal", amount: 90_000, said: "يسأل عن تمويل شخصي." }, 20);
  await closeFollow(db, { clientId: yasir, outcome: "lost", reason: "لم يرد بعد ثلاث محاولات.", actor: SYSTEM, now: ago(8) });

  // One a broker sent in from their own page this morning: nobody has taken it, and their word waits for an answer.
  await brokerSubmit(db, {
    broker: alMadar,
    input: { name: "هند", phone: "0500000037", city: "الخبر", kind: "mortgage", amount: 1_200_000, said: "موظفة في القطاع الخاص تريد تمويلاً عقارياً لفيلا، والدفعة الأولى جاهزة." },
    now: ago(0, 3),
  });

  // The made-up office's people each hold some, and two wait for whoever takes them.
  const people = new Map((await db.select({ id: users.id, name: users.name }).from(users)).map((person) => [person.name, person.id]));
  const give = async (clientId: number, name: string) => {
    const ownerId = people.get(name);
    if (ownerId != null) await assignRequest(db, { clientId, ownerId, actor: SYSTEM });
  };
  await give(bandar, "خالد");
  await give(waha, "خالد");
  await give(yasir, "خالد");
  await give(munira, "منى");
  await give(turki, "منى");
  await give(sara, "منى");

  // One of the open ones was due before today, as a list that was left for a day looks.
  await db.update(clients).set({ nextStepDue: addDays(today, -2) }).where(eq(clients.id, bandar));
}

/** Wording of the brokers: what a broker reads on their own page, and what the office reads about its brokers. */
import type { BrokerAccess, BrokerStanding } from "@/domain/brokers";
import { accountError, signInError } from "./auth";
import { contactError } from "./clients";
import { paperError } from "./documents";
import { openCount, requestsCount } from "./follow";
import { counted, dayLong, ltr, type CountForms } from "./format";
import { agoText } from "./messages";

/** Where a request stands, as its broker reads it. It says who the next move is with, and nothing the office wrote for itself. */
export const BROKER_STANDING: Record<BrokerStanding, string> = {
  received: "استلمناها",
  studying: "قيد الدراسة",
  papers: "بانتظار مستنداتك",
  waiting: "بانتظار رد",
  done: "تمّت",
  closed: "أُقفلت",
};

/** One line under the state: what it means for the broker now. */
export const BROKER_STANDING_SAY: Record<BrokerStanding, string> = {
  received: "وصلتنا معاملتك، وسيبدأ بها أحد موظفينا.",
  studying: "ندرسها الآن، ونكتب لك هنا بما يستجد.",
  papers: "نحتاج منك مستندات لنكمل. أرفقها من هنا.",
  waiting: "ننتظر رداً لنكمل. إن كان عندك جديد فاكتبه لنا.",
  done: "اكتملت هذه المعاملة.",
  closed: "أُقفلت هذه المعاملة دون نتيجة.",
};

/** The headline of a broker's page: how many of their requests are still open. */
export const brokerHeadline = (open: number, all: number): string => (open ? requestsCount(open) : all ? "لا معاملات مفتوحة" : "ارفع أول معاملة");

/**
 * Under it: what waits on the broker, when something does. It carries on from the headline, so it
 * agrees with the count the headline gave: "معاملتان" is followed by "مفتوحتان".
 */
export function brokerLede(papers: number, open: number): string {
  if (!open) return "";
  const are = open === 2 ? "مفتوحتان" : "مفتوحة";
  if (!papers) return `${are}، ونكتب لك هنا بكل جديد.`;
  if (open === 1) return `${are}، وتنتظر مستنداتك.`;
  if (papers >= open) return open === 2 ? `${are}، وكلتاهما تنتظر مستنداتك.` : `${are}، وكلها تنتظر مستنداتك.`;
  const of = open === 2 ? "منهما" : "منها";
  return papers === 1 ? `${are}، واحدة ${of} تنتظر مستنداتك.` : papers === 2 ? `${are}، اثنتان ${of} تنتظران مستنداتك.` : `${are}، ${ltr(papers)} ${of} تنتظر مستنداتك.`;
}

/** A file the broker sent, as the talk shows it on each side. */
export const BROKER_FILE_SAID = { mine: (name: string) => `أرفقت: ${name}`, theirs: (name: string) => `أرفق الوسيط: ${name}` };

/** What the broker's page says once something was sent. */
export const BROKER_SAVED: Record<string, string> = { new: "وصلتنا المعاملة" };

const BROKER_ERROR: Record<string, string> = {
  BROKER_EMPTY: "اكتب ما يطلبه العميل، ولو في سطر.",
  BROKER_LIMIT: "وصلت حد اليوم. أكمل غداً، أو تواصل مع المكتب.",
  UPLOAD_LIMIT: "وصلت حد الملفات لليوم. أكمل غداً، أو تواصل مع المكتب.",
  FILE_LIMIT: "في هذه المعاملة ملفات كثيرة تنتظر الفرز. تواصل مع المكتب قبل أن ترفق المزيد.",
  INVALID_INPUT: "اكتب اسم العميل أو عنوان المعاملة.",
  NOTE_EMPTY: "اكتب رسالتك أولاً.",
  NOT_FOUND: "هذه المعاملة لم تعد متاحة. ارجع إلى معاملاتك.",
  DEMO: "هذه نسخة تجريبية: لا تُحفظ فيها ملفات.",
};
export const BROKER_ERROR_CODES = Object.keys(BROKER_ERROR);

/** Why something a broker sent was not kept. A file's own refusals are said as they are everywhere else. */
export function brokerError(code: string): string {
  if (Object.hasOwn(BROKER_ERROR, code)) return BROKER_ERROR[code]!;
  if (code.startsWith("FILE_") || code === "NO_FILE" || code === "UNREADABLE") return paperError(code);
  return code === "BAD_PHONE" ? contactError(code) : "تعذر الإرسال. حاول مرة أخرى.";
}

const DOOR_ERROR: Record<string, string> = {
  BAD_CREDENTIALS: "رقم الجوال أو كلمة المرور غير صحيحة.",
  INVITE_CLOSED: "هذه الدعوة لم تعد تعمل. اطلب دعوة جديدة من المكتب.",
  DEMO: "هذه نسخة تجريبية: لا حساب فيها لتغييره.",
};
export const BROKER_DOOR_ERROR_CODES = Object.keys(DOOR_ERROR);

/**
 * Why a broker was not let in, or why a password they typed was not kept. One sentence covers a
 * wrong password and a number that has no account. A lock and a password's own rules are said as
 * they are to the office's people.
 */
export function brokerDoorError(code: string, doing: "enter" | "save" = "enter"): string {
  if (Object.hasOwn(DOOR_ERROR, code)) return DOOR_ERROR[code]!;
  if (code === "LOCKED" || code === "TOO_MANY") return signInError(code);
  if (code === "WRONG_PASSWORD" || code === "PASSWORD_SHORT" || code === "PASSWORD_LONG") return accountError(code);
  return doing === "enter" ? "تعذر الدخول. حاول مرة أخرى." : "تعذر الحفظ. حاول مرة أخرى.";
}

const BROKERS: CountForms = { one: "وسيط واحد", two: "وسيطان", few: "وسطاء", many: "وسيطاً" };

/** The head of the office's list of brokers: "4 وسطاء، واحد منهم موقوف." */
export function brokersText(total: number, stopped: number): string {
  if (!total) return "لا وسطاء بعد.";
  const all = counted(total, BROKERS);
  if (!stopped) return `${all}.`;
  if (total === 1) return `${all}، وهو موقوف.`;
  if (stopped === total) return total === 2 ? `${all}، كلاهما موقوف.` : `${all}، كلهم موقوفون.`;
  const pronoun = total === 2 ? "منهما" : "منهم";
  return stopped === 1 ? `${all}، واحد ${pronoun} موقوف.` : stopped === 2 ? `${all}، اثنان ${pronoun} موقوفان.` : `${all}، ${ltr(stopped)} ${pronoun} موقوفون.`;
}

/** How many of a broker's requests are open: "3 مفتوحة من 5", "معاملتان مفتوحتان", "لا معاملات بعد". */
export function brokerLoad(open: number, total: number): string {
  if (!total) return "لا معاملات بعد";
  if (!open) return total === 1 ? "معاملة واحدة مقفلة" : total === 2 ? "معاملتان مقفلتان" : `${requestsCount(total)}، كلها مقفلة`;
  if (open === total) return openCount(open);
  return `${ltr(open)} مفتوحة من ${ltr(total)}`;
}

/** A broker's word is the last one on some of their requests: the office owes them an answer. */
export const brokerWaits = (requests: number): string => (requests === 1 ? "ينتظر ردك" : `ينتظر ردك في ${ltr(requests)}`);

/** Whether a broker has come in, and when they last opened their page. */
export function brokerSeen(access: BrokerAccess, lastSeenAt: Date | null, now: Date): string {
  if (access === "invited") return "بانتظار دخوله";
  if (access === "lapsed") return "انتهت دعوته";
  return lastSeenAt ? `فتح صفحته ${agoText(lastSeenAt, now)}` : "لم يفتح صفحته بعد";
}

/** Where a broker stands with their account, in a sentence the manager acts on. Nothing is said about one that simply works. */
export function brokerAccessSay(access: BrokerAccess, inviteUntil: Date | null): string {
  switch (access) {
    case "invited":
      return inviteUntil ? `دعوته جاهزة، وتنتظره حتى ${dayLong(inviteUntil)}.` : "دعوته جاهزة.";
    case "lapsed":
      return "انتهت دعوته قبل أن يختار كلمة مروره.";
    case "locked":
      return "حسابه مقفل ربع ساعة بعد محاولات خاطئة. إن نسي كلمة مروره فجهّز له دعوة جديدة.";
    case "stopped":
      return "حسابه موقوف. معاملاته باقية عندك كما هي.";
    case "in":
      return "";
  }
}

/**
 * The message that carries a broker their invitation, ready to send from the office's own WhatsApp.
 * It says what the address is for, that it is theirs alone and works once, and where they come back
 * to afterwards.
 */
export const brokerInvite = (name: string, url: string, home: string): string =>
  `مرحباً ${name}، هذه دعوتك إلى مسار لرفع معاملاتك ومتابعتها.\nاختر كلمة مرورك من هنا:\n${url}\nالدعوة لك وحدك، وتعمل مرة واحدة خلال أسبوع.\nبعدها تدخل برقم جوالك وكلمة مرورك من:\n${home}`;

/** The files written as coming through a broker that are not tied to them yet. */
export function looseText(names: string[]): string {
  const shown = names.slice(0, 3).join("، ");
  const more = names.length > 3 ? " وغيرها" : "";
  return `${requestsCount(names.length)} باسمه دون ربط: ${shown}${more}.`;
}

const OFFICE_ERROR: Record<string, string> = {
  BROKER_KNOWN: "عندك وسيط بهذا الاسم. ميّزه باسم آخر.",
  INVALID_INPUT: "اكتب اسم الوسيط.",
  BAD_PHONE: "اكتب جواله بعشرة أرقام تبدأ بـ 05. به يدخل إلى حسابه.",
  PHONE_TAKEN: "هذا الجوال لوسيط آخر عندك.",
  NOT_FOUND: "هذا الوسيط لم يعد موجوداً. حدّث الصفحة.",
};
export const BROKERS_ERROR_CODES = Object.keys(OFFICE_ERROR);

/** Why a change to a broker was not saved. */
export const brokersError = (code: string): string => OFFICE_ERROR[code] ?? "تعذر الحفظ. حاول مرة أخرى.";

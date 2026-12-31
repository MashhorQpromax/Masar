/** Wording of the follow-up app. */
import { addDays, daysUntil, followDay, type FollowEvent, type FollowGroup, type FollowKind, type FollowState } from "@/domain/follow";
import { contactError } from "./clients";
import { paperError } from "./documents";
import { countedInWords, dayShort, dueIn } from "./format";

export const FOLLOW_STATE: Record<FollowState, string> = {
  new: "جديدة",
  waiting_reply: "بانتظار رد",
  waiting_docs: "بانتظار مستندات",
  studying: "قيد الدراسة",
  won: "تمّت",
  lost: "لم تنجح",
};

export const FOLLOW_KIND: Record<FollowKind, string> = {
  mortgage: "رهن عقاري",
  settle: "سداد وإعادة تمويل",
  personal: "تمويل شخصي",
  business: "تمويل شركات",
  vat: "تمويل الضريبة",
  asset: "بضمان أصل",
  development: "تمويل مشروع",
};

/** What each quick tap writes in the log, and the step it leaves behind. */
export const FOLLOW_EVENT: Record<FollowEvent, { label: string; said: string; next: string }> = {
  no_answer: { label: "ما رد", said: "تواصلنا معه ولم يرد.", next: "إعادة الاتصال" },
  promised: { label: "وعد بالرد", said: "رد ووعد بالرجوع إلينا.", next: "متابعة رده" },
  asked_docs: { label: "طلبنا مستندات", said: "طلبنا منه المستندات.", next: "متابعة وصول المستندات" },
  got_docs: { label: "وصلت المستندات", said: "وصلت المستندات.", next: "دراسة الطلب" },
};

export const FOLLOW_GROUP: Record<FollowGroup, string> = { late: "متأخرة", today: "اليوم", ahead: "القادمة", undated: "بلا موعد" };

const REQUESTS = { one: "معاملة واحدة", two: "معاملتان", few: "معاملات", many: "معاملة" };
export const requestsCount = (n: number): string => countedInWords(n, REQUESTS);
/** How many requests are open, with the agreement the count asks for: "معاملتان مفتوحتان", "ثلاث معاملات مفتوحة". */
export const openCount = (n: number): string => `${requestsCount(n)} ${n === 2 ? "مفتوحتان" : "مفتوحة"}`;

/** The headline of the day: what waits now, late or due today. */
export const dayHeadline = (waiting: number, open: number): string => (waiting ? requestsCount(waiting) : open ? "لا شيء ينتظرك اليوم" : "ابدأ بأول معاملة");

const noon = (day: string): Date => new Date(`${day}T09:00:00Z`);
const weekday = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { weekday: "long", timeZone: "Asia/Riyadh" });

/** When a request is followed up next: "متأخر يومين", "اليوم", "غداً", "الأحد", "12 يناير". */
export function dueText(due: string | null, today: string): string {
  if (!due) return "بلا موعد";
  const days = daysUntil(due, today);
  if (days <= 0) return dueIn(days);
  if (days === 1) return "غداً";
  return days < 7 ? weekday.format(noon(due)) : dayShort(noon(due));
}

/**
 * The days a person picks from for the next follow-up: tomorrow, the day after and a week on, each on
 * a working day. A request that just arrived can also be for today, whatever day today is.
 */
export function dayChoices(today: string, options: { withToday?: boolean } = {}): { day: string; label: string }[] {
  const seen = new Set<string>();
  const ahead = [1, 2, 7]
    .map((days) => followDay(today, days))
    .filter((day) => !seen.has(day) && seen.add(day))
    .map((day) => ({ day, label: day === addDays(today, 7) ? "بعد أسبوع" : dueText(day, today) }));
  return options.withToday ? [{ day: today, label: dueText(today, today) }, ...ahead] : ahead;
}

/** What the list says once something was saved. */
export const SAVED: Record<string, string> = { follow: "حُفظت المتابعة", new: "أُضيفت المعاملة", closed: "أُقفلت المعاملة", told: "وصلت كلمتك للوسيط", taken: "صارت معك" };

/** What the system writes on a file itself. */
export const REOPENED_SAID = "أُعيد فتح المعاملة.";
/** What the broker of a reopened request reads, so the last word they have is not that it was closed. */
export const REOPENED_TO_BROKER = "أعدنا فتح هذه المعاملة.";
/** A broker sent a number the office already holds: the number stays on the file that holds it, and the office is told. */
export const HELD_PHONE_SAID = (fileNo: string): string => `الجوال الذي كتبه الوسيط مسجل في الملف ${fileNo}، فلم يُكتب هنا.`;

/** Whose requests a list shows. */
export const FOLLOW_OF = { all: "الكل", mine: "معاملاتي", none: "لم تُسند" } as const;

/** Who a request is with, in a word beside it. */
export const withText = (owner: string | null): string => (owner ? `مع ${owner.trim().split(/\s+/)[0]}` : "لم تُسند");

const ERRORS: Record<string, string> = {
  FOLLOW_EMPTY: "اكتب ما حدث، أو اختر من الأزرار.",
  FOLLOW_ENDED: "هذه المعاملة مقفلة. أعد فتحها أولاً.",
  FOLLOW_DAY: "اختر موعداً من اليوم فصاعداً.",
  FOLLOW_DEAL: "لهذه المعاملة صفقة جارية. تُقفل من صفحة الصفقة.",
  FOLLOW_TAKEN: "استلمها زميل قبلك. حدّث الصفحة.",
  ASSIGN_REFUSED: "هذا الحساب لا يتابع معاملات. اختر غيره.",
  NO_BROKER: "هذه المعاملة بلا وسيط يقرأ ما تكتبه له.",
};
export const FOLLOW_ERROR_CODES = Object.keys(ERRORS);
export const followError = (code: string, params: Record<string, string> = {}): string => ERRORS[code] ?? contactError(code, params);

const FILE_ERRORS: Record<string, string> = {
  FILE_LIMIT: "في هذه المعاملة 30 ملفاً لم تُفرز، وهو الحد. افرزها من الملف كاملاً ثم أضف.",
  NOT_FOUND: "هذه المعاملة لم تعد متاحة لك. ارجع إلى القائمة.",
};
/** Why a file added to a request from the app was not kept. */
export const followFileError = (code: string): string => FILE_ERRORS[code] ?? paperError(code);

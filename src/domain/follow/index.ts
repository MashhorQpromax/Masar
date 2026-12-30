import { digitsOf } from "../shared/phone";
import { foldText } from "../shared/text";

/**
 * Following up a request: where it stands, when it is touched next, and what a word about it suggests.
 * Pure: a day is a text "yyyy-mm-dd" and "today" is always given.
 */

/** A request in the office's hands, by who the next move is waiting on. */
export const FOLLOW_OPEN = ["new", "waiting_reply", "waiting_docs", "studying"] as const;
/** A request that ended: done, or closed without a result. */
export const FOLLOW_ENDED = ["won", "lost"] as const;
export const FOLLOW_STATES = [...FOLLOW_OPEN, ...FOLLOW_ENDED] as const;
export type FollowOpen = (typeof FOLLOW_OPEN)[number];
export type FollowEnded = (typeof FOLLOW_ENDED)[number];
export type FollowState = (typeof FOLLOW_STATES)[number];

export const isFollowOpen = (value: unknown): value is FollowOpen => (FOLLOW_OPEN as readonly unknown[]).includes(value);
export const isFollowState = (value: unknown): value is FollowState => (FOLLOW_STATES as readonly unknown[]).includes(value);

/** What is asked for. */
export const FOLLOW_KINDS = ["mortgage", "settle", "personal", "business", "vat", "asset", "development"] as const;
export type FollowKind = (typeof FOLLOW_KINDS)[number];
export const isFollowKind = (value: unknown): value is FollowKind => (FOLLOW_KINDS as readonly unknown[]).includes(value);

/** What usually happens on a follow-up. Each one is a tap that fills the rest. */
export const FOLLOW_EVENTS = ["no_answer", "promised", "asked_docs", "got_docs"] as const;
export type FollowEvent = (typeof FOLLOW_EVENTS)[number];

/** Where an event leaves the request, and in how many days it is looked at again. */
export const AFTER_EVENT: Record<FollowEvent, { state: FollowOpen; days: number }> = {
  no_answer: { state: "waiting_reply", days: 1 },
  promised: { state: "waiting_reply", days: 2 },
  asked_docs: { state: "waiting_docs", days: 2 },
  got_docs: { state: "studying", days: 1 },
};

const DAY = 86_400_000;
const at = (day: string): number => Date.parse(`${day}T00:00:00Z`);

/** True for a real calendar day written yyyy-mm-dd. */
export const isDay = (text: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(at(text)) && new Date(at(text)).toISOString().slice(0, 10) === text;

export const addDays = (day: string, days: number): string => new Date(at(day) + days * DAY).toISOString().slice(0, 10);

/** Days from `today` to `day`. Negative when it has passed. */
export const daysUntil = (day: string, today: string): number => Math.round((at(day) - at(today)) / DAY);

/** The day itself, or the Sunday after it when it falls on the weekend (Friday and Saturday). */
export function workday(day: string): string {
  const weekday = new Date(at(day)).getUTCDay();
  return weekday === 5 ? addDays(day, 2) : weekday === 6 ? addDays(day, 1) : day;
}

/** The working day a follow-up falls on when it is asked for in `days` days. */
export const followDay = (today: string, days: number): string => workday(addDays(today, days));

export type FollowGroup = "late" | "today" | "ahead" | "undated";

export function groupOf(due: string | null, today: string): FollowGroup {
  if (!due) return "undated";
  const days = daysUntil(due, today);
  return days < 0 ? "late" : days === 0 ? "today" : "ahead";
}

/** The order a list is worked through: what is late first, then by day, then what has no day. */
export function byDue(a: { due: string | null; touchedAt: Date }, b: { due: string | null; touchedAt: Date }): number {
  if (a.due !== b.due) return a.due == null ? 1 : b.due == null ? -1 : a.due < b.due ? -1 : 1;
  return b.touchedAt.getTime() - a.touchedAt.getTime();
}

/** What a search reads of a request. */
export interface Findable {
  name: string;
  fileNo: string;
  phone: string | null;
  city: string | null;
  source: string | null;
  nextStep: string | null;
}

/**
 * The requests a search finds: every word typed must be in the name, the file number, the city, who
 * brought it or the next step. A number of four digits or more is also looked for in the mobile, for
 * a person allowed to see one, however it was typed (05…, 5… or 9665…).
 */
export function findRequests<T extends Findable>(rows: T[], typed: string, byPhone: boolean): T[] {
  const words = foldText(typed).split(" ").filter(Boolean).slice(0, 6);
  if (!words.length) return rows;
  return rows.filter((row) => {
    const text = foldText([row.name, row.fileNo, row.city, row.source, row.nextStep].filter(Boolean).join(" "));
    const phone = digitsOf(row.phone ?? "");
    return words.every((word) => {
      if (text.includes(word)) return true;
      const digits = digitsOf(word)
        .replace(/^(00)?966(?=5)/, "")
        .replace(/^0(?=5)/, "");
      return byPhone && digits.length >= 4 && phone.includes(digits);
    });
  });
}

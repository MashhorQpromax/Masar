import { describe, expect, it } from "vitest";
import { dayChoices, dayHeadline, dueText, FOLLOW_ERROR_CODES, FOLLOW_EVENT, FOLLOW_GROUP, FOLLOW_KIND, FOLLOW_STATE, followError, openCount, requestsCount, SAVED } from "@/copy/follow";
import { NOTE_KIND } from "@/copy/clients";
import { FOLLOW_EVENTS, FOLLOW_KINDS, FOLLOW_STATES } from "@/domain/follow";

const plain = (text: string) => text.replace(/[⁦⁩]/g, "");
const broken = /undefined|NaN|null|\[object|[A-Za-z_]{3,}|—|–/;
// No emoji anywhere in the office's wording.
const emoji = /\p{Extended_Pictographic}/u;

describe("the wording of the follow-up app", () => {
  it("has a word for every state, kind, event and group", () => {
    for (const state of FOLLOW_STATES) expect(FOLLOW_STATE[state], state).toBeTruthy();
    for (const kind of FOLLOW_KINDS) expect(FOLLOW_KIND[kind], kind).toBeTruthy();
    for (const event of FOLLOW_EVENTS) {
      const said = FOLLOW_EVENT[event];
      expect(said.label && said.said && said.next, event).toBeTruthy();
      // What is written in the log is a sentence. What goes on a button is not.
      expect(said.said.endsWith("."), event).toBe(true);
      expect(said.label.endsWith("."), event).toBe(false);
    }
    const all = [...Object.values(FOLLOW_STATE), ...Object.values(FOLLOW_KIND), ...Object.values(FOLLOW_GROUP), ...Object.values(SAVED), ...Object.values(FOLLOW_EVENT).flatMap((said) => Object.values(said))];
    for (const text of all) {
      expect(text).not.toMatch(broken);
      expect(text).not.toMatch(emoji);
    }
    expect(new Set(Object.values(FOLLOW_STATE)).size).toBe(FOLLOW_STATES.length);
    expect(NOTE_KIND.follow).toBe("متابعة");
  });

  it("says when a request is followed up next", () => {
    const today = "2026-12-30";
    expect(dueText(null, today)).toBe("بلا موعد");
    expect(dueText("2026-12-30", today)).toBe("اليوم");
    expect(dueText("2026-12-31", today)).toBe("غداً");
    expect(dueText("2027-01-03", today)).toBe("الأحد");
    expect(plain(dueText("2027-01-06", today))).toBe("6 يناير");
    expect(dueText("2026-12-29", today)).toBe("متأخر يوماً");
    expect(dueText("2026-12-28", today)).toBe("متأخر يومين");
    expect(plain(dueText("2026-12-20", today))).toBe("متأخر 10 أيام");
    for (const day of ["2026-12-01", "2026-12-30", "2027-01-02", "2027-02-10"]) expect(dueText(day, today)).not.toMatch(broken);
  });

  it("offers tomorrow, the day after and a week on, each once and on a working day", () => {
    // A Wednesday: tomorrow is Thursday, the day after falls on the weekend and moves to Sunday.
    expect(dayChoices("2026-12-30")).toEqual([
      { day: "2026-12-31", label: "غداً" },
      { day: "2027-01-03", label: "الأحد" },
      { day: "2027-01-06", label: "بعد أسبوع" },
    ]);
    // A Thursday: tomorrow and the day after are both the weekend, and Sunday is offered once.
    expect(dayChoices("2026-12-31")).toEqual([
      { day: "2027-01-03", label: "الأحد" },
      { day: "2027-01-07", label: "بعد أسبوع" },
    ]);
    // A request that just arrived can be for today, on any day of the week.
    expect(dayChoices("2026-12-30", { withToday: true }).map((choice) => choice.label)).toEqual(["اليوم", "غداً", "الأحد", "بعد أسبوع"]);
    expect(dayChoices("2027-01-01", { withToday: true })[0]).toEqual({ day: "2027-01-01", label: "اليوم" });
    // A Friday: a week on is a Friday too, and is said by its own day.
    expect(dayChoices("2027-01-01").map((choice) => choice.day)).toEqual(["2027-01-03", "2027-01-10"]);
    for (let from = 0; from < 7; from++) {
      const today = `2027-01-${String(4 + from).padStart(2, "0")}`;
      const choices = dayChoices(today);
      expect(new Set(choices.map((choice) => choice.day)).size).toBe(choices.length);
      expect(new Set(choices.map((choice) => choice.label)).size).toBe(choices.length);
      for (const choice of choices) expect(choice.day > today).toBe(true);
    }
  });

  it("counts requests the way Arabic does", () => {
    expect(requestsCount(1)).toBe("معاملة واحدة");
    expect(requestsCount(2)).toBe("معاملتان");
    expect(requestsCount(5)).toBe("خمس معاملات");
    expect(requestsCount(19)).toBe("19 معاملة");
    // What is said of them agrees with the count: two take the dual.
    expect(openCount(1)).toBe("معاملة واحدة مفتوحة");
    expect(openCount(2)).toBe("معاملتان مفتوحتان");
    expect(openCount(4)).toBe("أربع معاملات مفتوحة");
    expect(openCount(19)).toBe("19 معاملة مفتوحة");
    expect(dayHeadline(2, 6)).toBe("معاملتان");
    expect(dayHeadline(0, 6)).toBe("لا شيء ينتظرك اليوم");
    expect(dayHeadline(0, 0)).toBe("ابدأ بأول معاملة");
  });

  it("has a sentence for every refusal of the app, and falls back to the file's own", () => {
    for (const code of ["FOLLOW_EMPTY", "FOLLOW_ENDED", "FOLLOW_DAY", "FOLLOW_DEAL"]) expect(FOLLOW_ERROR_CODES, code).toContain(code);
    for (const code of [...FOLLOW_ERROR_CODES, "BAD_PHONE", "PHONE_TAKEN", "REASON_EMPTY", "NOT_FOUND", "INVALID_INPUT"]) {
      const text = followError(code, { fileNo: "C-014" });
      expect(plain(text).replace("C-014", ""), code).not.toMatch(broken);
      expect(text.endsWith("."), code).toBe(true);
      expect(text, code).not.toBe(followError("NO_SUCH_CODE"));
    }
    expect(plain(followError("PHONE_TAKEN", { fileNo: "C-014" }))).toContain("C-014");
  });
});

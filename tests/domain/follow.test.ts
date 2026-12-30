import { describe, expect, it } from "vitest";
import { addDays, AFTER_EVENT, byDue, daysUntil, findRequests, FOLLOW_ENDED, FOLLOW_EVENTS, FOLLOW_OPEN, FOLLOW_STATES, followDay, groupOf, isDay, isFollowKind, isFollowOpen, isFollowState, workday } from "@/domain/follow";

describe("the days of a follow-up", () => {
  it("knows a real day from anything else", () => {
    expect(isDay("2026-12-30")).toBe(true);
    expect(isDay("2028-02-29")).toBe(true);
    expect(isDay("2027-02-29")).toBe(false);
    expect(isDay("2026-13-01")).toBe(false);
    expect(isDay("2026/12/30")).toBe(false);
    expect(isDay("30-12-2026")).toBe(false);
    expect(isDay("")).toBe(false);
  });

  it("counts days across a month and a year", () => {
    expect(addDays("2026-12-30", 2)).toBe("2027-01-01");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
    expect(daysUntil("2027-01-03", "2026-12-30")).toBe(4);
    expect(daysUntil("2026-12-28", "2026-12-30")).toBe(-2);
    expect(daysUntil("2026-12-30", "2026-12-30")).toBe(0);
  });

  it("moves a follow-up off the weekend to the Sunday after it", () => {
    // 30 December 2026 is a Wednesday.
    expect(workday("2026-12-31")).toBe("2026-12-31");
    expect(workday("2027-01-01")).toBe("2027-01-03");
    expect(workday("2027-01-02")).toBe("2027-01-03");
    expect(workday("2027-01-03")).toBe("2027-01-03");
    expect(followDay("2026-12-30", 1)).toBe("2026-12-31");
    expect(followDay("2026-12-30", 2)).toBe("2027-01-03");
    expect(followDay("2026-12-31", 1)).toBe("2027-01-03");
    expect(followDay("2026-12-30", 7)).toBe("2027-01-06");
    // Whatever the day asked from, the day given is never a Friday or a Saturday.
    for (let from = 0; from < 14; from++) {
      for (const days of [1, 2, 3, 7]) {
        const weekday = new Date(`${followDay(addDays("2026-12-30", from), days)}T00:00:00Z`).getUTCDay();
        expect([5, 6]).not.toContain(weekday);
      }
    }
  });
});

describe("where a request stands in the list", () => {
  it("is late, for today, ahead or without a day", () => {
    expect(groupOf("2026-12-29", "2026-12-30")).toBe("late");
    expect(groupOf("2026-12-30", "2026-12-30")).toBe("today");
    expect(groupOf("2026-12-31", "2026-12-30")).toBe("ahead");
    expect(groupOf(null, "2026-12-30")).toBe("undated");
  });

  it("is worked through from the one that waited longest, and what has no day comes last", () => {
    const at = (iso: string) => new Date(iso);
    const rows = [
      { name: "no day, older", due: null, touchedAt: at("2026-12-01T00:00:00Z") },
      { name: "ahead", due: "2027-01-03", touchedAt: at("2026-12-29T00:00:00Z") },
      { name: "today, touched first", due: "2026-12-30", touchedAt: at("2026-12-28T00:00:00Z") },
      { name: "late", due: "2026-12-27", touchedAt: at("2026-12-20T00:00:00Z") },
      { name: "today, touched last", due: "2026-12-30", touchedAt: at("2026-12-29T00:00:00Z") },
      { name: "no day, newer", due: null, touchedAt: at("2026-12-15T00:00:00Z") },
    ];
    expect(rows.sort(byDue).map((row) => row.name)).toEqual(["late", "today, touched last", "today, touched first", "ahead", "no day, newer", "no day, older"]);
  });
});

describe("the states of a request", () => {
  it("are open or ended, and never both", () => {
    expect([...FOLLOW_OPEN, ...FOLLOW_ENDED]).toEqual([...FOLLOW_STATES]);
    for (const state of FOLLOW_OPEN) expect(isFollowOpen(state)).toBe(true);
    for (const state of FOLLOW_ENDED) expect(isFollowOpen(state)).toBe(false);
    for (const state of FOLLOW_STATES) expect(isFollowState(state)).toBe(true);
    for (const other of ["", "closed", "toString", null, undefined, 3]) {
      expect(isFollowState(other)).toBe(false);
      expect(isFollowOpen(other)).toBe(false);
      expect(isFollowKind(other)).toBe(false);
    }
    expect(isFollowKind("vat")).toBe(true);
  });

  it("gives every usual event an open state and a day to look again", () => {
    for (const event of FOLLOW_EVENTS) {
      expect(isFollowOpen(AFTER_EVENT[event].state), event).toBe(true);
      expect(AFTER_EVENT[event].days, event).toBeGreaterThan(0);
    }
    expect(AFTER_EVENT.no_answer).toEqual({ state: "waiting_reply", days: 1 });
    expect(AFTER_EVENT.asked_docs.state).toBe("waiting_docs");
    expect(AFTER_EVENT.got_docs.state).toBe("studying");
  });
});

describe("a search in the requests", () => {
  const row = (over: Partial<{ name: string; fileNo: string; phone: string | null; city: string | null; source: string | null; nextStep: string | null }>) => ({ name: "خالد", fileNo: "C-031", phone: "966500000031", city: "مكة", source: null, nextStep: null, ...over });
  const rows = [row({}), row({ name: "أحمد آل سارة", fileNo: "C-032", phone: "966500000032", city: "جدة", source: "وسيط الشرقية" }), row({ name: "مؤسسة الواحة", fileNo: "C-033", phone: null, city: null, nextStep: "دراسة الطلب" })];
  const names = (typed: string, byPhone = true) => findRequests(rows, typed, byPhone).map((found) => found.name);

  it("finds by name, file number, city, who brought it and the next step", () => {
    expect(names("")).toHaveLength(3);
    expect(names("   ")).toHaveLength(3);
    expect(names("خالد")).toEqual(["خالد"]);
    expect(names("c-032")).toEqual(["أحمد آل سارة"]);
    expect(names("جدة")).toEqual(["أحمد آل سارة"]);
    expect(names("الشرقية")).toEqual(["أحمد آل سارة"]);
    expect(names("دراسة")).toEqual(["مؤسسة الواحة"]);
    expect(names("لا أحد")).toEqual([]);
  });

  it("reads look-alike letters as one, and asks for every word", () => {
    expect(names("احمد ال ساره")).toEqual(["أحمد آل سارة"]);
    expect(names("أحمد مكة")).toEqual([]);
    expect(names("مؤسسه الواحه")).toEqual(["مؤسسة الواحة"]);
  });

  it("finds a mobile however it was typed, only for a person who may see one", () => {
    expect(names("0500000032")).toEqual(["أحمد آل سارة"]);
    expect(names("500000032")).toEqual(["أحمد آل سارة"]);
    expect(names("966500000032")).toEqual(["أحمد آل سارة"]);
    expect(names("٠٥٠٠٠٠٠٠٣٢")).toEqual(["أحمد آل سارة"]);
    expect(names("0032")).toEqual(["أحمد آل سارة"]);
    expect(names("0500000032", false)).toEqual([]);
    // Three digits are too few to mean a number, and still find a file number.
    expect(names("032")).toEqual(["أحمد آل سارة"]);
    expect(names("003")).toEqual([]);
  });
});

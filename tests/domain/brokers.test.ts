import { describe, expect, it } from "vitest";
import { BROKER_DAILY, BROKER_LINES, BROKER_STANDINGS, BROKER_TOKEN, brokersMove, byBrokerOrder, fromBroker, isBrokerLine, standingEnded, standingOf } from "@/domain/brokers";
import { FOLLOW_STATES } from "@/domain/follow";

describe("what a broker is told about a request", () => {
  it("follows the office's own state and says less", () => {
    expect(FOLLOW_STATES.map((state) => [state, standingOf(state)])).toEqual([
      ["new", "received"],
      ["waiting_reply", "waiting"],
      ["waiting_docs", "papers"],
      ["studying", "studying"],
      ["won", "done"],
      ["lost", "closed"],
    ]);
    // Every state of the office has a standing, and every standing is one the page has a word for.
    for (const state of FOLLOW_STATES) expect(BROKER_STANDINGS).toContain(standingOf(state));
    expect(new Set(FOLLOW_STATES.map(standingOf)).size).toBe(BROKER_STANDINGS.length);
  });

  it("treats a file the office never followed, or a state it does not know, as received", () => {
    expect(standingOf(null)).toBe("received");
    expect(standingOf("")).toBe("received");
    expect(standingOf("toString")).toBe("received");
    expect(standingOf("rejected")).toBe("received");
  });

  it("knows what has ended and what waits on the broker", () => {
    expect(BROKER_STANDINGS.filter(standingEnded)).toEqual(["done", "closed"]);
    expect(BROKER_STANDINGS.filter(brokersMove)).toEqual(["papers"]);
  });
});

describe("the order a broker reads their list in", () => {
  const at = (hour: number) => new Date(Date.UTC(2026, 11, 30, hour));

  it("puts what waits on them first, then what moved last, and what ended at the end", () => {
    const rows = [
      { name: "أُقفلت اليوم", standing: "closed", touchedAt: at(12) },
      { name: "قيد الدراسة أمس", standing: "studying", touchedAt: at(1) },
      { name: "تنتظر مستنداته منذ أيام", standing: "papers", touchedAt: at(0) },
      { name: "استلمناها الآن", standing: "received", touchedAt: at(11) },
      { name: "تمّت قبلها", standing: "done", touchedAt: at(3) },
      { name: "تنتظر مستنداته اليوم", standing: "papers", touchedAt: at(9) },
      { name: "بانتظار رد", standing: "waiting", touchedAt: at(6) },
    ] as const;
    expect([...rows].sort(byBrokerOrder).map((row) => row.name)).toEqual([
      "تنتظر مستنداته اليوم",
      "تنتظر مستنداته منذ أيام",
      "استلمناها الآن",
      "بانتظار رد",
      "قيد الدراسة أمس",
      "أُقفلت اليوم",
      "تمّت قبلها",
    ]);
  });
});

describe("a broker's link", () => {
  it("is thirty-two letters of the kind a link carries, and nothing else is looked up", () => {
    expect(BROKER_TOKEN.test("Hpe--8WTC0J-Leh1VpJpMDZNy7rZv4Bx")).toBe(true);
    expect(BROKER_TOKEN.test("a".repeat(32))).toBe(true);
    for (const text of ["", "a".repeat(31), "a".repeat(33), `${"a".repeat(31)}/`, `${"a".repeat(31)} `, `${"a".repeat(31)}%`, `${"a".repeat(32)}\n`, "../".repeat(10) + "ab", `${"a".repeat(31)}ي`]) {
      expect(BROKER_TOKEN.test(text), JSON.stringify(text)).toBe(false);
    }
  });

  it("may do only so much in a day", () => {
    expect(BROKER_DAILY).toEqual({ requests: 30, words: 150, files: 30 });
  });
});

describe("the lines of the talk with a broker", () => {
  it("are three kinds, two of them the broker's own", () => {
    expect(BROKER_LINES).toEqual(["from_broker", "broker_file", "to_broker"]);
    expect(BROKER_LINES.filter(fromBroker)).toEqual(["from_broker", "broker_file"]);
    for (const kind of BROKER_LINES) expect(isBrokerLine(kind)).toBe(true);
  });

  it("leave out everything the office writes for itself", () => {
    for (const kind of ["follow", "note", "status", "call", "whatsapp", "", "toString", "FROM_BROKER"]) {
      expect(isBrokerLine(kind), kind).toBe(false);
      expect(fromBroker(kind), kind).toBe(false);
    }
  });
});

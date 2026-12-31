import { describe, expect, it } from "vitest";
import {
  accessOf,
  BROKER_ACCESS,
  BROKER_ACCOUNT,
  BROKER_DAILY,
  BROKER_HOME,
  BROKER_LINES,
  BROKER_LOGIN,
  BROKER_NEW,
  BROKER_SESSION_DAYS,
  BROKER_STANDINGS,
  brokerRequestPath,
  brokersMove,
  byBrokerOrder,
  fromBroker,
  INVITE_DAYS,
  INVITE_TOKEN,
  invitePath,
  isBrokerLine,
  standingEnded,
  standingOf,
} from "@/domain/brokers";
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

describe("a broker's account", () => {
  const now = new Date("2026-12-30T07:00:00Z");
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  const of = (over: Partial<Parameters<typeof accessOf>[0]> = {}) => accessOf({ active: true, hasPassword: false, inviteExpiresAt: null, lockedUntil: null, ...over }, now);

  it("is invited until its broker chooses a password, and lapsed when the invitation ran out first", () => {
    expect(of({ inviteExpiresAt: at(1) })).toBe("invited");
    // At its last moment an invitation has run out, as the door reads it.
    expect(of({ inviteExpiresAt: now })).toBe("lapsed");
    expect(of({ inviteExpiresAt: at(-1) })).toBe("lapsed");
    expect(of()).toBe("lapsed");
  });

  it("is in once there is a password, and locked for as long as a lock stands", () => {
    expect(of({ hasPassword: true })).toBe("in");
    expect(of({ hasPassword: true, lockedUntil: at(15) })).toBe("locked");
    expect(of({ hasPassword: true, lockedUntil: now })).toBe("in");
    expect(of({ hasPassword: true, lockedUntil: at(-1) })).toBe("in");
    // An invitation left on the row says nothing about one who has a password.
    expect(of({ hasPassword: true, inviteExpiresAt: at(1) })).toBe("in");
    // With no password there is nothing to lock.
    expect(of({ lockedUntil: at(15), inviteExpiresAt: at(1) })).toBe("invited");
  });

  it("is stopped before anything else is said of it", () => {
    for (const over of [{}, { hasPassword: true }, { hasPassword: true, lockedUntil: at(15) }, { inviteExpiresAt: at(1) }]) expect(of({ ...over, active: false }), JSON.stringify(over)).toBe("stopped");
  });

  it("stands in one of five ways, and no other", () => {
    expect(BROKER_ACCESS).toEqual(["stopped", "locked", "in", "invited", "lapsed"]);
    const met = new Set<string>();
    for (const active of [true, false]) for (const hasPassword of [true, false]) for (const lockedUntil of [null, at(15), at(-1)]) for (const inviteExpiresAt of [null, at(1), at(-1)]) met.add(accessOf({ active, hasPassword, lockedUntil, inviteExpiresAt }, now));
    expect([...met].sort()).toEqual([...BROKER_ACCESS].sort());
  });

  it("waits a week for its broker, and keeps them signed in a month", () => {
    expect(INVITE_DAYS).toBe(7);
    expect(BROKER_SESSION_DAYS).toBe(30);
  });

  it("is invited by thirty-two letters of the kind an address carries, and nothing else is looked up", () => {
    expect(INVITE_TOKEN.test("Hpe--8WTC0J-Leh1VpJpMDZNy7rZv4Bx")).toBe(true);
    expect(INVITE_TOKEN.test("a".repeat(32))).toBe(true);
    for (const text of ["", "a".repeat(31), "a".repeat(33), `${"a".repeat(31)}/`, `${"a".repeat(31)} `, `${"a".repeat(31)}%`, `${"a".repeat(32)}\n`, "../".repeat(10) + "ab", `${"a".repeat(31)}ي`]) {
      expect(INVITE_TOKEN.test(text), JSON.stringify(text)).toBe(false);
    }
  });

  it("lives at addresses that carry no secret, but for the invitation", () => {
    expect([BROKER_HOME, BROKER_LOGIN, BROKER_ACCOUNT, BROKER_NEW, brokerRequestPath(7)]).toEqual(["/b", "/b/login", "/b/me", "/b/new", "/b/r/7"]);
    expect(invitePath("Hpe--8WTC0J-Leh1VpJpMDZNy7rZv4Bx")).toBe("/b/start/Hpe--8WTC0J-Leh1VpJpMDZNy7rZv4Bx");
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

import { describe, expect, it } from "vitest";
import { accountError, signInError } from "@/copy/auth";
import {
  BROKER_DOOR_ERROR_CODES,
  BROKER_ERROR_CODES,
  BROKER_FILE_SAID,
  BROKER_SAVED,
  BROKER_STANDING,
  BROKER_STANDING_SAY,
  brokerAccessSay,
  brokerDoorError,
  brokerError,
  brokerHeadline,
  brokerInvite,
  brokerLede,
  brokerLoad,
  BROKERS_ERROR_CODES,
  brokerSeen,
  brokersError,
  brokersText,
  brokerWaits,
  looseText,
} from "@/copy/brokers";
import { contactError, NOTE_KIND } from "@/copy/clients";
import { paperError } from "@/copy/documents";
import { FOLLOW_OF, followFileError, HELD_PHONE_SAID, SAVED, withText } from "@/copy/follow";
import { BROKER_ACCESS, BROKER_LINES, BROKER_STANDINGS } from "@/domain/brokers";

const plain = (text: string) => text.replace(/[⁦⁩]/g, "");
const broken = /undefined|NaN|null|\[object|[A-Za-z_]{3,}|—|–/;
// No emoji anywhere in the office's wording, nor in what a broker reads.
const emoji = /\p{Extended_Pictographic}/u;
const clean = (text: string, about = text) => {
  expect(text, about).not.toMatch(broken);
  expect(text, about).not.toMatch(emoji);
  expect(text.trim(), about).toBe(text);
};
const UNKNOWN = "تعذر الإرسال. حاول مرة أخرى.";

describe("what a broker reads about a request", () => {
  it("has a word and a line for every standing, each said its own way", () => {
    for (const standing of BROKER_STANDINGS) {
      clean(BROKER_STANDING[standing], standing);
      clean(BROKER_STANDING_SAY[standing], standing);
      // A line is a sentence. A word on a chip is not.
      expect(BROKER_STANDING_SAY[standing].endsWith("."), standing).toBe(true);
      expect(BROKER_STANDING[standing].endsWith("."), standing).toBe(false);
    }
    expect(new Set(Object.values(BROKER_STANDING)).size).toBe(BROKER_STANDINGS.length);
    expect(Object.keys(BROKER_STANDING)).toEqual([...BROKER_STANDINGS]);
    // Only the standing that waits on the broker speaks of their papers.
    expect(BROKER_STANDINGS.filter((standing) => BROKER_STANDING[standing].includes("مستنداتك"))).toEqual(["papers"]);
  });

  it("never tells a broker why a request was closed", () => {
    expect(BROKER_STANDING_SAY.closed).toBe("أُقفلت هذه المعاملة دون نتيجة.");
  });

  it("says how many are open, and what waits on the broker, in words that agree", () => {
    expect(brokerHeadline(0, 0)).toBe("ارفع أول معاملة");
    expect(brokerHeadline(0, 4)).toBe("لا معاملات مفتوحة");
    expect(brokerHeadline(1, 1)).toBe("معاملة واحدة");
    expect(brokerHeadline(2, 5)).toBe("معاملتان");
    expect(brokerHeadline(3, 3)).toBe("ثلاث معاملات");
    expect(brokerHeadline(12, 20)).toBe("12 معاملة");

    expect(brokerLede(0, 0)).toBe("");
    expect(brokerLede(0, 1)).toBe("مفتوحة، ونكتب لك هنا بكل جديد.");
    expect(brokerLede(1, 1)).toBe("مفتوحة، وتنتظر مستنداتك.");
    expect(brokerLede(0, 2)).toBe("مفتوحتان، ونكتب لك هنا بكل جديد.");
    expect(brokerLede(1, 2)).toBe("مفتوحتان، واحدة منهما تنتظر مستنداتك.");
    expect(brokerLede(2, 2)).toBe("مفتوحتان، وكلتاهما تنتظر مستنداتك.");
    expect(brokerLede(1, 5)).toBe("مفتوحة، واحدة منها تنتظر مستنداتك.");
    expect(brokerLede(2, 5)).toBe("مفتوحة، اثنتان منها تنتظران مستنداتك.");
    expect(plain(brokerLede(4, 5))).toBe("مفتوحة، 4 منها تنتظر مستنداتك.");
    expect(brokerLede(5, 5)).toBe("مفتوحة، وكلها تنتظر مستنداتك.");
    for (let open = 0; open <= 12; open++) {
      for (let papers = 0; papers <= open; papers++) {
        const lede = brokerLede(papers, open);
        if (open) clean(lede, `${papers} of ${open}`);
        clean(brokerHeadline(open, open), String(open));
      }
    }
  });

  it("shows a file the broker sent by its name, on each side of the talk", () => {
    expect(BROKER_FILE_SAID.mine("تعريف الراتب.pdf")).toBe("أرفقت: تعريف الراتب.pdf");
    expect(BROKER_FILE_SAID.theirs("تعريف الراتب.pdf")).toBe("أرفق الوسيط: تعريف الراتب.pdf");
    for (const said of Object.values(BROKER_SAVED)) clean(said);
  });
});

describe("why something a broker sent was not kept", () => {
  it("has its own word for every refusal a broker can meet", () => {
    const met = ["BROKER_EMPTY", "BROKER_LIMIT", "UPLOAD_LIMIT", "FILE_LIMIT", "INVALID_INPUT", "NOTE_EMPTY", "NOT_FOUND", "DEMO"];
    expect([...BROKER_ERROR_CODES].sort()).toEqual([...met].sort());
    for (const code of met) {
      const said = brokerError(code);
      clean(said, code);
      expect(said, code).not.toBe(UNKNOWN);
    }
    expect(new Set(met.map(brokerError)).size).toBe(met.length);
  });

  it("says a file's own refusals as they are said everywhere else, and a wrong number as one", () => {
    for (const code of ["FILE_TYPE", "FILE_TOO_LARGE", "NO_FILE", "UNREADABLE", "BAD_PHONE"]) {
      const said = brokerError(code);
      expect(said, code).not.toMatch(emoji);
      expect(said, code).not.toMatch(/undefined|NaN|null|\[object/);
      expect(said, code).not.toBe(UNKNOWN);
    }
    expect(brokerError("FILE_TYPE")).toBe(paperError("FILE_TYPE"));
    expect(brokerError("BAD_PHONE")).toBe(contactError("BAD_PHONE"));
    expect(brokerError("FILE_TYPE")).not.toBe(brokerError("FILE_TOO_LARGE"));
  });

  it("never names a file number, another file, or the office's limits on a paper", () => {
    // A number the office already holds is not a refusal the broker hears of at all.
    expect(brokerError("PHONE_TAKEN")).toBe(UNKNOWN);
    expect(brokerError("FILE_LIMIT")).not.toMatch(/\d/);
    for (const code of [...BROKER_ERROR_CODES, "FILE_TYPE", "FILE_TOO_LARGE", "PHONE_TAKEN", "ID_TAKEN", "anything"]) expect(brokerError(code), code).not.toMatch(/C-\d/);
    expect(brokerError("anything")).toBe(UNKNOWN);
    expect(brokerError("toString")).toBe(UNKNOWN);
  });
});

describe("what a broker reads at the door", () => {
  it("gives one sentence for a wrong password and for a number that has no account", () => {
    expect(brokerDoorError("BAD_CREDENTIALS")).toBe("رقم الجوال أو كلمة المرور غير صحيحة.");
    // It names both, so it says which of the two was wrong to nobody.
    expect(brokerDoorError("BAD_CREDENTIALS")).toContain("رقم الجوال");
    expect(brokerDoorError("BAD_CREDENTIALS")).toContain("كلمة المرور");
  });

  it("says a lock, a closed address and a password's own rules as the office's people read them", () => {
    for (const code of ["LOCKED", "TOO_MANY"]) expect(brokerDoorError(code), code).toBe(signInError(code));
    for (const code of ["WRONG_PASSWORD", "PASSWORD_SHORT", "PASSWORD_LONG"]) expect(brokerDoorError(code, "save"), code).toBe(accountError(code));
  });

  it("sends a broker whose invitation no longer works back to the office, never to a form", () => {
    expect(brokerDoorError("INVITE_CLOSED")).toBe("هذه الدعوة لم تعد تعمل. اطلب دعوة جديدة من المكتب.");
  });

  it("has a word for everything the door can answer, and a plain one for anything else", () => {
    expect([...BROKER_DOOR_ERROR_CODES].sort()).toEqual(["BAD_CREDENTIALS", "DEMO", "INVITE_CLOSED"]);
    const met = [...BROKER_DOOR_ERROR_CODES, "LOCKED", "TOO_MANY", "WRONG_PASSWORD", "PASSWORD_SHORT", "PASSWORD_LONG"];
    for (const code of met) {
      clean(brokerDoorError(code), code);
      expect(brokerDoorError(code), code).not.toBe(brokerDoorError("anything"));
    }
    expect(new Set(met.map((code) => brokerDoorError(code))).size).toBe(met.length);
    expect(brokerDoorError("anything")).toBe("تعذر الدخول. حاول مرة أخرى.");
    expect(brokerDoorError("anything", "save")).toBe("تعذر الحفظ. حاول مرة أخرى.");
    expect(brokerDoorError("toString")).toBe("تعذر الدخول. حاول مرة أخرى.");
  });
});

describe("what the office reads about its brokers", () => {
  it("counts them, and the stopped ones among them, in words that agree", () => {
    expect(brokersText(0, 0)).toBe("لا وسطاء بعد.");
    expect(brokersText(1, 0)).toBe("وسيط واحد.");
    expect(brokersText(1, 1)).toBe("وسيط واحد، وهو موقوف.");
    expect(brokersText(2, 0)).toBe("وسيطان.");
    expect(brokersText(2, 1)).toBe("وسيطان، واحد منهما موقوف.");
    expect(brokersText(2, 2)).toBe("وسيطان، كلاهما موقوف.");
    expect(brokersText(4, 1)).toBe("4 وسطاء، واحد منهم موقوف.");
    expect(brokersText(4, 2)).toBe("4 وسطاء، اثنان منهم موقوفان.");
    expect(plain(brokersText(12, 5))).toBe("12 وسيطاً، 5 منهم موقوفون.");
    expect(brokersText(3, 3)).toBe("3 وسطاء، كلهم موقوفون.");
    for (let total = 0; total <= 12; total++) for (let stopped = 0; stopped <= total; stopped++) clean(brokersText(total, stopped), `${stopped} of ${total}`);
  });

  it("says how much of a broker's work is open", () => {
    expect(brokerLoad(0, 0)).toBe("لا معاملات بعد");
    expect(brokerLoad(1, 1)).toBe("معاملة واحدة مفتوحة");
    expect(brokerLoad(2, 2)).toBe("معاملتان مفتوحتان");
    expect(brokerLoad(3, 3)).toBe("ثلاث معاملات مفتوحة");
    expect(plain(brokerLoad(3, 5))).toBe("3 مفتوحة من 5");
    expect(brokerLoad(0, 1)).toBe("معاملة واحدة مقفلة");
    expect(brokerLoad(0, 2)).toBe("معاملتان مقفلتان");
    expect(brokerLoad(0, 4)).toBe("أربع معاملات، كلها مقفلة");
    for (let total = 0; total <= 12; total++) for (let open = 0; open <= total; open++) clean(brokerLoad(open, total), `${open} of ${total}`);
  });

  it("says when a broker waits for an answer, whether they came in, and when they last looked", () => {
    expect(brokerWaits(1)).toBe("ينتظر ردك");
    expect(plain(brokerWaits(3))).toBe("ينتظر ردك في 3");
    const now = new Date("2026-12-30T09:00:00Z");
    expect(brokerSeen("in", null, now)).toBe("لم يفتح صفحته بعد");
    expect(brokerSeen("in", new Date("2026-12-30T08:59:40Z"), now)).toBe("فتح صفحته الآن");
    expect(brokerSeen("in", new Date("2026-12-30T08:40:00Z"), now)).toBe("فتح صفحته قبل 20 دقيقة");
    expect(brokerSeen("locked", new Date("2026-12-30T07:00:00Z"), now)).toBe("فتح صفحته قبل ساعتين");
    expect(brokerSeen("stopped", new Date("2026-12-30T07:00:00Z"), now)).toBe("فتح صفحته قبل ساعتين");
    // One with an invitation in hand is awaited, new or starting over: what the row says of an earlier account is not said.
    expect(brokerSeen("invited", null, now)).toBe("بانتظار دخوله");
    expect(brokerSeen("invited", new Date("2026-12-20T07:00:00Z"), now)).toBe("بانتظار دخوله");
    expect(brokerSeen("lapsed", null, now)).toBe("انتهت دعوته");
    for (const access of BROKER_ACCESS) for (const seen of [null, new Date("2026-12-20T07:00:00Z")]) clean(brokerSeen(access, seen, now), access);
  });

  it("says where a broker stands with their account, and nothing of one that simply works", () => {
    const until = new Date("2027-01-06T07:00:00Z");
    expect(brokerAccessSay("in", null)).toBe("");
    expect(brokerAccessSay("invited", until)).toBe("دعوته جاهزة، وتنتظره حتى الأربعاء 6 يناير.");
    expect(brokerAccessSay("invited", null)).toBe("دعوته جاهزة.");
    expect(brokerAccessSay("lapsed", null)).toBe("انتهت دعوته قبل أن يختار كلمة مروره.");
    expect(brokerAccessSay("locked", null)).toBe("حسابه مقفل ربع ساعة بعد محاولات خاطئة. إن نسي كلمة مروره فجهّز له دعوة جديدة.");
    expect(brokerAccessSay("stopped", null)).toBe("حسابه موقوف. معاملاته باقية عندك كما هي.");
    for (const access of BROKER_ACCESS) {
      const said = brokerAccessSay(access, access === "invited" ? until : null);
      if (access !== "in") clean(said, access);
      // A sentence, when anything is said.
      expect(said === "" || said.endsWith("."), access).toBe(true);
    }
    expect(new Set(BROKER_ACCESS.map((access) => brokerAccessSay(access, null))).size).toBe(BROKER_ACCESS.length);
  });

  it("writes the message that carries a broker their invitation", () => {
    const url = "https://masarfin.com/b/start/Hpe--8WTC0J-Leh1VpJpMDZNy7rZv4Bx";
    const home = "https://masarfin.com/b";
    const invite = brokerInvite("أبو فهد", url, home);
    expect(invite.split("\n")).toEqual([
      "مرحباً أبو فهد، هذه دعوتك إلى مسار لرفع معاملاتك ومتابعتها.",
      "اختر كلمة مرورك من هنا:",
      url,
      "الدعوة لك وحدك، وتعمل مرة واحدة خلال أسبوع.",
      "بعدها تدخل برقم جوالك وكلمة مرورك من:",
      home,
    ]);
    // Each address stands on a line of its own, so a tap opens it whole.
    expect(invite).toContain(`\n${url}\n`);
    expect(invite.endsWith(`\n${home}`)).toBe(true);
    // It carries no password: there is none until the broker chooses it.
    expect(invite).not.toMatch(emoji);
  });

  it("names the files written under a broker's name that are not tied to them", () => {
    expect(looseText(["خالد"])).toBe("معاملة واحدة باسمه دون ربط: خالد.");
    expect(looseText(["خالد", "منيرة"])).toBe("معاملتان باسمه دون ربط: خالد، منيرة.");
    expect(looseText(["خالد", "منيرة", "تركي"])).toBe("ثلاث معاملات باسمه دون ربط: خالد، منيرة، تركي.");
    expect(looseText(["خالد", "منيرة", "تركي", "سارة", "هند"])).toBe("خمس معاملات باسمه دون ربط: خالد، منيرة، تركي وغيرها.");
  });

  it("has a word for every refusal of a change to a broker", () => {
    expect([...BROKERS_ERROR_CODES].sort()).toEqual(["BAD_PHONE", "BROKER_KNOWN", "INVALID_INPUT", "NOT_FOUND", "PHONE_TAKEN"]);
    expect(new Set(BROKERS_ERROR_CODES.map(brokersError)).size).toBe(BROKERS_ERROR_CODES.length);
    // The office is told what the mobile is for, since a broker cannot be added without one.
    expect(brokersError("BAD_PHONE")).toContain("05");
    for (const code of BROKERS_ERROR_CODES) {
      clean(brokersError(code), code);
      expect(brokersError(code), code).not.toBe(brokersError("anything"));
    }
    clean(brokersError("anything"));
  });
});

describe("the wording the follow-up app gained with brokers and a team", () => {
  it("names every line of the talk with a broker where the office reads its files", () => {
    for (const kind of BROKER_LINES) clean(NOTE_KIND[kind]!, kind);
    expect(new Set(BROKER_LINES.map((kind) => NOTE_KIND[kind])).size).toBe(BROKER_LINES.length);
  });

  it("says who a request is with by a first name, and when it is with nobody", () => {
    expect(withText("منى العتيبي")).toBe("مع منى");
    expect(withText("  خالد  ")).toBe("مع خالد");
    expect(withText(null)).toBe("لم تُسند");
    expect(Object.values(FOLLOW_OF)).toEqual(["الكل", "معاملاتي", "لم تُسند"]);
  });

  it("tells the office of a number a broker sent that another file holds, and the person that their word reached the broker", () => {
    expect(HELD_PHONE_SAID("C-012")).toBe("الجوال الذي كتبه الوسيط مسجل في الملف C-012، فلم يُكتب هنا.");
    expect(SAVED.told).toBe("وصلت كلمتك للوسيط");
  });

  it("says why a file added from the app was not kept", () => {
    expect(followFileError("FILE_LIMIT")).toContain("30");
    for (const code of ["FILE_LIMIT", "NOT_FOUND", "FILE_TYPE", "FILE_TOO_LARGE", "NO_FILE", "DEMO"]) expect(followFileError(code), code).not.toMatch(emoji);
    expect(followFileError("NOT_FOUND")).not.toBe(followFileError("FILE_TYPE"));
  });
});

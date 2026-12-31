import { describe, expect, it } from "vitest";
import { AUDIT_AREA, auditAction, auditDetail, eventsCount, NOBODY } from "@/copy/audit";
import { FINANCE_TYPE } from "@/copy/eligibility";
import { AUDIT_ACTIONS, AUDIT_AREA_NAMES } from "@/domain/audit";
import { STAGES } from "@/domain/deal";
import { PAPER_CODES } from "@/domain/documents";

const broken = /undefined|NaN|null|\[object|—|–/;
const strip = (text: string) => text.replace(/[⁦⁩]/g, "");

describe("what an event in the audit log is called", () => {
  it("names every event and every part of the office in Arabic", () => {
    const names = AUDIT_ACTIONS.map(auditAction);
    for (const [index, name] of names.entries()) {
      expect(name, AUDIT_ACTIONS[index]).toMatch(/[؀-ۿ]/);
      expect(name, AUDIT_ACTIONS[index]).not.toMatch(/[a-z_.]{3,}/);
      expect(name, AUDIT_ACTIONS[index]).not.toBe("حدث آخر");
    }
    // Two events never read as the same thing.
    expect(new Set(names).size).toBe(names.length);
    for (const area of AUDIT_AREA_NAMES) expect(AUDIT_AREA[area], area).toMatch(/[؀-ۿ]/);
    expect(new Set(Object.values(AUDIT_AREA)).size).toBe(AUDIT_AREA_NAMES.length);
  });

  it("still names an event from a newer build", () => {
    expect(auditAction("something.new")).toBe("حدث آخر");
    expect(auditDetail("something.new", { a: 1 })).toBe("");
    expect(NOBODY).toBe("بلا حساب");
  });
});

describe("the detail beside an event", () => {
  it("says how a person came in, and why a way in failed", () => {
    expect(auditDetail("login", { method: "password" })).toBe("بكلمة المرور");
    expect(auditDetail("login", { method: "password+totp" })).toBe("بكلمة المرور ورمز التطبيق");
    expect(auditDetail("login", { method: "passkey" })).toBe("بالبصمة");
    expect(auditDetail("login", { method: "whatsapp" })).toBe("برمز واتساب");
    expect(auditDetail("login_failed", { method: "password", inactive: true })).toBe("بكلمة المرور، الحساب موقوف");
    expect(auditDetail("login_failed", { method: "code", stopped: true })).toBe("برمز واتساب، الرمز موقوف لكثرة الخطأ");
    expect(strip(auditDetail("login_failed", { email: "someone@masar.example" }))).toBe("بريد لا حساب له: someone@masar.example");
    // An address is Latin text inside an Arabic line, so it is isolated.
    expect(auditDetail("login_failed", { email: "someone@masar.example" })).toContain("⁦someone@masar.example⁩");
    expect(auditDetail("login_code_sent", { channel: "whatsapp" })).toBe("");
    expect(auditDetail("login_code_sent", { channel: "whatsapp", failed: "131026" })).toBe("لم يُرسل");
  });

  it("says which door it was when a broker came in, left, or was turned back", () => {
    expect(auditDetail("login", { method: "password", door: "broker" })).toBe("بكلمة المرور، من باب الوسطاء");
    expect(auditDetail("login", { method: "invite", door: "broker" })).toBe("من دعوته، من باب الوسطاء");
    expect(auditDetail("logout", { door: "broker" })).toBe("من باب الوسطاء");
    expect(auditDetail("logout", {})).toBe("");
    expect(auditDetail("login_failed", { method: "password", door: "broker" })).toBe("بكلمة المرور، من باب الوسطاء");
    expect(auditDetail("login_failed", { method: "password", inactive: true, door: "broker" })).toBe("بكلمة المرور، الحساب موقوف، من باب الوسطاء");
    expect(auditDetail("login_failed", { method: "password", unset: true, door: "broker" })).toBe("بكلمة المرور، لم يختر كلمة مروره بعد، من باب الوسطاء");
    expect(auditDetail("login_failed", { method: "password_change", door: "broker" })).toBe("عند تغيير كلمة المرور، من باب الوسطاء");
    // A number nobody has is not kept, so there is nothing to say of it but the door.
    expect(auditDetail("login_failed", { door: "broker" })).toBe("من باب الوسطاء");
    // Only the brokers' door is named: the office's own needs no word.
    expect(auditDetail("login", { method: "password", door: "office" })).toBe("بكلمة المرور");
  });

  it("says what changed on an account without saying a phone", () => {
    expect(auditDetail("user.create", { role: "analyst" })).toBe("محلل ائتماني");
    expect(auditDetail("user.update", { changed: ["role"], role: { from: "officer", to: "analyst" } })).toBe("من مسؤول علاقة إلى محلل ائتماني");
    expect(auditDetail("user.update", { changed: ["active"], active: false })).toBe("أُوقف");
    expect(auditDetail("user.update", { changed: ["active"], active: true })).toBe("عاد يعمل");
    expect(auditDetail("user.update", { changed: ["phone"] })).toBe("الجوال");
    expect(auditDetail("user.update", { changed: ["role", "phone"], role: { from: "viewer", to: "officer" } })).toBe("من مطّلع إلى مسؤول علاقة، الجوال");
    expect(auditDetail("user.signin_reset", { passkeys: 2, authenticator: true })).toBe("تطبيق المصادقة، مفتاحا مرور");
    expect(auditDetail("user.signin_reset", { passkeys: 0, authenticator: false })).toBe("");
    expect(auditDetail("user.password_reset", {})).toBe("");
  });

  it("says what changed on a file by the name of the field, never its value", () => {
    expect(auditDetail("client.contact", { changed: ["phone", "nationalId"] })).toBe("الجوال، رقم الهوية");
    expect(auditDetail("client.contact", { changed: ["phone"], adopted: 2, via: "inbox" })).toBe("الجوال، انضمت رسالتان، من الوارد");
    expect(auditDetail("client.update", { changed: ["salaryBank"] })).toBe("بنك الراتب");
    // A field this wording does not know is left out, not shown as a code.
    expect(auditDetail("client.update", { changed: ["somethingNew", "city"] })).toBe("المدينة");
    expect(auditDetail("client.reject", { reason: "  العجز لا يُغلق  " })).toBe("العجز لا يُغلق");
    expect(auditDetail("credit.report_review", { suspension: true, travelBan: true })).toBe("إيقاف خدمات، منع سفر");
    expect(auditDetail("credit.report_review", { suspension: false })).toBe("");
  });

  it("says a project was opened, or how much of it changed, and never a figure of it", () => {
    expect(auditDetail("project.save", { created: true })).toBe("مشروع جديد");
    expect(auditDetail("project.save", { changed: ["hasPermit"] })).toBe("تغيّر بيان واحد");
    expect(auditDetail("project.save", { changed: ["landValue", "requested"] })).toBe("تغيّر بيانان");
    expect(auditDetail("project.save", { changed: ["owner", "requested", "landValue", "purpose"] })).toBe("تغيّر 4 بيانات");
    expect(auditDetail("project.save", { changed: Array.from({ length: 12 }, (_, i) => `fact${i}`) })).toBe("تغيّر 12 بياناً");
    expect(auditDetail("project.save", { changed: [] })).toBe("");
    expect(auditDetail("project.save", {})).toBe("");
  });

  it("says where a deal moved to and which lender was chosen", () => {
    for (const [stage] of STAGES) {
      const text = auditDetail("deal.stage", { from: "study", to: stage });
      expect(text, stage).toMatch(/^إلى [؀-ۿ]/);
    }
    expect(auditDetail("deal.stage", { to: "nowhere" })).toBe("");
    expect(auditDetail("deal.route", { mortgage: { lender: "بنك الرياض" }, personal: { lender: "بنك الرياض" } })).toBe("بنك الرياض");
    expect(auditDetail("deal.route", { mortgage: { lender: "بنك الرياض" }, personal: { lender: "مصرف الراجحي" } })).toBe("بنك الرياض، مصرف الراجحي");
    expect(auditDetail("deal.route", { mortgage: null, personal: { lender: "مصرف الراجحي" } })).toBe("مصرف الراجحي");
    expect(auditDetail("deal.save", { structure: "mortgage_personal" })).toBe("");
  });

  it("names a paper by what it is called, never by its code", () => {
    expect(auditDetail("doc.upload", { paper: "id" })).toBe("الهوية الوطنية");
    expect(auditDetail("doc.upload", { paper: "id", via: "portal" })).toBe("الهوية الوطنية، من صفحة العميل");
    expect(auditDetail("doc.upload", { paper: "id", via: "whatsapp" })).toBe("الهوية الوطنية، من واتساب");
    // A file waiting to be put under its paper says which way it came in.
    expect(auditDetail("doc.upload", { paper: "inbox", via: "whatsapp" })).toBe("وصل ولم يُفرز، من واتساب");
    expect(auditDetail("doc.upload", { paper: "inbox", via: "broker" })).toBe("وصل ولم يُفرز، من الوسيط");
    expect(auditDetail("doc.upload", { paper: "inbox" })).toBe("وصل ولم يُفرز");
    expect(auditDetail("doc.review", { paper: "deed", verdict: "verified" })).toBe("صك العقار، سليم");
    expect(auditDetail("doc.review", { paper: "deed", verdict: "rejected" })).toBe("صك العقار، يُعاد");
    expect(auditDetail("doc.move", { from: "inbox", to: "deed" })).toBe("إلى صك العقار");
    for (const code of PAPER_CODES) expect(auditDetail("doc.open", { paper: code }), code).toMatch(/^[\u0600-\u06ff]/);
    expect(auditDetail("doc.open", { paper: "custom:7" })).toBe("مستند أضفناه");
    expect(auditDetail("doc.open", { paper: "no_such_paper" })).toBe("");
    expect(auditDetail("doc.open", {})).toBe("");
  });

  it("says where a follow-up left a request, who took it, and never what was said", () => {
    expect(auditDetail("client.follow", { to: "new", opened: true })).toBe("معاملة جديدة");
    expect(auditDetail("client.follow", { to: "new", opened: true, broker: 3, via: "broker" })).toBe("معاملة جديدة، رفعها الوسيط من حسابه");
    expect(auditDetail("client.follow", { from: "new", to: "waiting_docs", event: "asked_docs" })).toBe("إلى بانتظار مستندات");
    expect(auditDetail("client.follow", { from: "new", to: "studying", took: true, toBroker: true })).toBe("إلى قيد الدراسة، واستلمها، مع كلمة للوسيط");
    expect(auditDetail("client.follow", { from: "studying", to: "lost", took: true })).toBe("إلى لم تنجح، واستلمها");
    // A word to the broker alone moves nothing.
    expect(auditDetail("client.follow", { toBroker: true })).toBe("كلمة للوسيط");
    expect(auditDetail("client.follow", { toBroker: true, took: true })).toBe("استلمها، كلمة للوسيط");
    expect(auditDetail("client.follow", { to: "toString" })).toBe("");
    expect(auditDetail("client.follow", { to: "new", said: "راتبه 9000 ورقمه 0500000031" })).toBe("إلى جديدة");
  });

  it("says who a request went to only by what happened, and what changed about a broker without a mobile", () => {
    expect(auditDetail("client.assign", { from: null, to: 4, took: true })).toBe("استلمها بنفسه");
    expect(auditDetail("client.assign", { from: 4, to: null })).toBe("أُعيدت بلا مسؤول");
    expect(auditDetail("client.assign", { from: 4, to: 5 })).toBe("");
    expect(auditDetail("client.broker", { from: 2, to: null })).toBe("فُك ربطها");
    expect(auditDetail("client.broker", { from: null, to: 2 })).toBe("");
    expect(auditDetail("client.broker_said", { broker: 2 })).toBe("");
    expect(auditDetail("broker.create", {})).toBe("");
    expect(auditDetail("broker.update", { changed: ["name"] })).toBe("الاسم");
    expect(auditDetail("broker.update", { changed: ["active"], active: false })).toBe("أُوقف حسابه");
    expect(auditDetail("broker.update", { changed: ["active"], active: true })).toBe("عاد حسابه يعمل");
    // A new mobile starts the broker over, and the line says so without the number.
    expect(auditDetail("broker.update", { changed: ["phone"], invited: true, phone: "966500000041" })).toBe("الجوال، وجُهزت له دعوة جديدة");
    expect(auditDetail("broker.update", { changed: ["name", "phone"], invited: true })).toBe("الاسم، الجوال، وجُهزت له دعوة جديدة");
    expect(auditDetail("broker.update", { changed: ["phone", "active"], active: false, invited: true })).toBe("الجوال، وجُهزت له دعوة جديدة، أُوقف حسابه");
    // An invitation, and whether a password stopped with it. The invitation itself is never in the log.
    expect(auditDetail("broker.invite", { reset: false })).toBe("");
    expect(auditDetail("broker.invite", { reset: true })).toBe("توقفت كلمة مروره السابقة");
    expect(auditDetail("broker.password", { via: "invite", door: "broker" })).toBe("اختارها من دعوته");
    expect(auditDetail("broker.password", { via: "change", door: "broker" })).toBe("غيّرها بنفسه");
    expect(auditDetail("broker.password", {})).toBe("");
  });

  it("says what was written down from a paper, and what the file took from one", () => {
    const plain = (action: string, details: Record<string, unknown>) => auditDetail(action, details).replace(/[\u2066\u2069]/g, "");
    expect(plain("doc.review", { paper: "salary_cert", verdict: "verified", stated: { totalSalary: 19800, basicSalary: 14500 } })).toBe("تعريف بالراتب لا يتجاوز شهراً، سليم، الراتب الإجمالي 19,800 · الأساسي 14,500");
    expect(plain("doc.review", { paper: "id", verdict: "verified", stated: { birthYear: 1986 } })).toBe("الهوية الوطنية، سليم، سنة الميلاد 1986");
    // A paper that goes back keeps no figure, whatever the log was handed.
    expect(plain("doc.review", { paper: "id", verdict: "rejected", stated: { birthYear: 1986 } })).toBe("الهوية الوطنية، يُعاد");
    expect(plain("doc.state", { paper: "id", stated: { birthYear: 1981 }, before: {} })).toBe("الهوية الوطنية، سنة الميلاد 1981");
    expect(plain("doc.state", { paper: "id", stated: {}, before: { birthYear: 1981 } })).toBe("الهوية الوطنية، سُحب ما كُتب منه");
    // A change to the file is said with both figures: the log is where a changed salary is traced back to its paper.
    expect(plain("client.fact_rely", { paper: "salary_cert", changes: { totalSalary: { from: 14100, to: 15000 }, basicSalary: { from: null, to: 11200 } } })).toBe(
      "الراتب الإجمالي: من 14,100 إلى 15,000، الراتب الأساسي: 11,200، عن تعريف الراتب",
    );
    expect(plain("client.fact_rely", { paper: "id", changes: { birthYear: { from: 1989, to: 1986 } } })).toBe("سنة الميلاد: من 1989 إلى 1986، عن الهوية");
    expect(plain("client.fact_rely", { paper: "custom:ab12", changes: { birthYear: { from: 1989, to: 1986 } } })).toBe("سنة الميلاد: من 1989 إلى 1986، عن مستند أضفناه");
    // A fact this wording does not know, and a figure that is not one, are left out.
    expect(plain("client.fact_rely", { paper: "id", changes: { nationality: { from: "a", to: "b" }, birthYear: { from: "1989", to: "1986" } } })).toBe("عن الهوية");
    expect(plain("client.fact_rely", {})).toBe("");
    expect(auditAction("client.fact_rely")).toBe("اعتماد ما في مستند على الملف");
    expect(auditAction("doc.state")).toBe("تسجيل ما في مستند");
  });

  it("says what a recommendation was approved as, what was open in it, and why", () => {
    expect(auditAction("study.approve")).toBe("اعتماد التوصية");
    expect(auditDetail("study.approve", { verdict: "eligible", complete: true, open: null, reason: null })).toBe("مؤهل مبدئياً، مكتملة");
    expect(
      auditDetail("study.approve", {
        verdict: "needs_verification",
        complete: false,
        open: { verify: true, missing: 2, unconfirmed: 0, conflict: 1, terms: true },
        reason: "الجهة أكدت الشرط هاتفياً",
      }),
    ).toBe("بحاجة إلى تحقق، فيها ناقصان وتعارض واحد وشروط لم تؤكدها الجهة المقترحة، الجهة أكدت الشرط هاتفياً");
    expect(auditDetail("study.approve", { verdict: "made_up", complete: false, open: { verify: true } })).toBe("فيها ما يحتاج تحققاً");
    expect(auditDetail("study.approve", {})).toBe("");
  });

  it("says what kind of message went out, and counts with Arabic agreement", () => {
    expect(auditDetail("wa.send", { kind: "papers" })).toBe("طلب المستندات");
    expect(auditDetail("wa.send", { kind: "reply", via: "manual" })).toBe("رد بكلماتك، من الجوال");
    expect(auditDetail("wa.send", { kind: "progress", ok: false })).toBe("أين وصل الملف، لم تُرسل");
    expect(auditDetail("wa.handled", { messages: 1 })).toBe("رسالة واحدة");
    expect(auditDetail("wa.handled", { messages: 3 })).toBe("3 رسائل");
    expect(auditDetail("link.open", { days: 14 })).toBe("صالح 14 يوماً");
    expect(auditDetail("link.close", { links: 2 })).toBe("رابطان");
    expect(auditDetail("lender.product_update", { changed: ["rate", "minSalary"], unconfirmed: [] })).toBe("شرطان");
    expect(auditDetail("lender.product_update", { changed: ["rate", "minSalary", "name"], unconfirmed: ["salary", "rate"] })).toBe("3 شروط، سقط تأكيد شرطان");
    // What an older build wrote beside the event confirms nothing.
    expect(auditDetail("lender.product_update", { changed: ["rate"], verified: true })).toBe("شرط واحد");
    expect(eventsCount(1)).toBe("حدث واحد");
    expect(eventsCount(2)).toBe("حدثان");
    expect(eventsCount(7)).toBe("7 أحداث");
    expect(eventsCount(60)).toBe("60 حدثاً");
  });

  it("says what was written down about a lender and what a lender decided", () => {
    expect(auditDetail("lender.rule_add", { title: "تطلب فحصاً طبياً", kind: "condition", lender: "بنك الرياض" })).toBe("اشتراط، بنك الرياض، تطلب فحصاً طبياً");
    // A note that names no lender holds for all of them.
    expect(auditDetail("lender.rule_add", { title: "كثرة الاستعلامات تضر", kind: "tip", lender: null })).toBe("طريقة، كل الجهات، كثرة الاستعلامات تضر");
    expect(auditDetail("lender.rule_add", { title: "ملاحظة", kind: "something" })).toBe("كل الجهات، ملاحظة");
    expect(auditDetail("lender.rule_archive", { title: "تطلب فحصاً طبياً" })).toBe("تطلب فحصاً طبياً");
    expect(auditDetail("lender.rule_archive", {})).toBe("");
    expect(auditDetail("lender.decision", { lender: "بنك الرياض", part: "mortgage", decision: "approved", onDeal: true })).toBe("موافقة، بنك الرياض، العقاري، حُسبت الصفقة عليه");
    expect(auditDetail("lender.decision", { lender: "بنك الرياض", part: "personal", decision: "rejected", onDeal: false })).toBe("رفض، بنك الرياض، الشخصي");
    expect(auditDetail("lender.decision", { lender: "بنك الرياض", part: "boat", decision: "maybe" })).toBe("بنك الرياض");
  });

  it("says which lender or product joined the catalogue, and which product stopped or came back", () => {
    expect(auditAction("lender.add")).toBe("إضافة جهة");
    expect(auditAction("lender.product_add")).toBe("إضافة منتج");
    expect(auditAction("lender.product_update")).toBe("تعديل منتج");
    expect(auditAction("lender.product_switch")).toBe("إيقاف منتج أو إعادته");
    expect(auditDetail("lender.add", { name: "بنك الخليج", type: "bank" })).toBe("بنك، بنك الخليج");
    expect(auditDetail("lender.add", { name: "شركة اليسر", type: "finance_company" })).toBe("شركة تمويل، شركة اليسر");
    expect(auditDetail("lender.add", { name: "بنك الخليج", type: "something" })).toBe("بنك الخليج");
    expect(auditDetail("lender.product_add", { lender: "بنك الخليج", financeType: "mortgage" })).toBe(`بنك الخليج، ${FINANCE_TYPE.mortgage}`);
    expect(auditDetail("lender.product_add", { lender: "بنك الخليج", financeType: "personal", verified: true })).toBe(`بنك الخليج، ${FINANCE_TYPE.personal}`);
    expect(auditAction("lender.terms_confirm")).toBe("تأكيد شروط منتج");
    expect(auditAction("lender.terms_withdraw")).toBe("سحب تأكيد شرط");
    expect(strip(auditDetail("lender.terms_confirm", { lender: "بنك الخليج", product: "التمويل الشخصي", terms: ["salary", "age", "rate"], kind: "lender_document", reference: "تعرفة الأفراد", confirmedOn: "2026-11-20", validUntil: "2027-02-20" }))).toBe(
      "بنك الخليج، التمويل الشخصي، 3 شروط، مستند من الجهة، حتى 20 فبراير 2027",
    );
    expect(auditDetail("lender.terms_confirm", { lender: "بنك الخليج", terms: ["rate"], kind: "hearsay" })).toBe("بنك الخليج، شرط واحد");
    expect(auditDetail("lender.terms_confirm", {})).toBe("");
    expect(auditDetail("lender.terms_withdraw", { lender: "بنك الخليج", product: "التمويل الشخصي", terms: ["rate", "amount"] })).toBe("بنك الخليج، التمويل الشخصي، شرطان");
    expect(auditDetail("lender.product_add", { lender: "بنك الخليج", financeType: "boat" })).toBe("بنك الخليج");
    expect(auditDetail("lender.product_switch", { active: false, lender: "بنك الخليج" })).toBe("أُوقف، بنك الخليج");
    expect(auditDetail("lender.product_switch", { active: true, lender: "بنك الخليج" })).toBe("عاد يعمل، بنك الخليج");
    expect(auditDetail("lender.product_switch", { lender: "بنك الخليج" })).toBe("بنك الخليج");
    expect(auditDetail("lender.product_switch", {})).toBe("");
  });

  it("says which special condition was written or taken off, and what a client answered", () => {
    expect(auditAction("lender.condition_add")).toBe("إضافة شرط خاص");
    expect(auditAction("lender.condition_remove")).toBe("حذف شرط خاص");
    expect(auditAction("client.condition_answer")).toBe("جواب العميل عن شرط جهة");
    expect(auditDetail("lender.condition_add", { lender: "بنك الخليج", product: "التمويل الشخصي", condition: { id: "4", kind: "guarantor", text: "موظف حكومي", unmet: "action" }, unconfirmed: false })).toBe("بنك الخليج، التمويل الشخصي، كفيل");
    // A list that was confirmed is no longer: the event says so.
    expect(auditDetail("lender.condition_add", { lender: "بنك الخليج", product: "التمويل الشخصي", condition: { id: "5", kind: "min_amount", amount: 20000 }, unconfirmed: true })).toBe("بنك الخليج، التمويل الشخصي، أدنى تمويل، سقط تأكيد قائمة الشروط");
    expect(auditDetail("lender.condition_remove", { lender: "بنك الخليج", product: "التمويل الشخصي", condition: { id: "5", kind: "inquiries", count: 3, months: 6 }, unconfirmed: true })).toBe("بنك الخليج، التمويل الشخصي، حد الاستعلامات، سقط تأكيد قائمة الشروط");
    expect(auditDetail("lender.condition_remove", { lender: "بنك الخليج", condition: { kind: "riddle" } })).toBe("بنك الخليج");
    expect(auditDetail("lender.condition_add", {})).toBe("");
    expect(auditDetail("client.condition_answer", { lender: "بنك الخليج", product: "التمويل الشخصي", condition: "4", kind: "guarantor", answer: "met", before: null })).toBe("بنك الخليج، كفيل، مستوفى");
    expect(auditDetail("client.condition_answer", { lender: "بنك الخليج", kind: "collateral", answer: "unmet", before: "met" })).toBe("بنك الخليج، ضمان أو رهن، غير مستوفى");
    // An answer taken back is said as that. A detail the log lost says nothing it does not know.
    expect(auditDetail("client.condition_answer", { lender: "بنك الخليج", kind: "other", answer: null, before: "met" })).toBe("بنك الخليج، شرط آخر، سُحب الجواب");
    expect(auditDetail("client.condition_answer", { lender: "بنك الخليج", kind: "riddle", answer: "perhaps" })).toBe("بنك الخليج");
    expect(auditDetail("client.condition_answer", {})).toBe("");
    expect(auditDetail("client.update", { changed: ["contractType"] })).toContain("نوع العقد");
  });

  it("reads whatever the log holds without breaking or showing a code", () => {
    const strange: (Record<string, unknown> | null | undefined)[] = [
      null,
      undefined,
      {},
      { method: 5, changed: "phone", role: "boss", paper: 12, to: { a: 1 }, kind: [], reason: 7, messages: "3", days: Number.NaN, links: null, passkeys: -1, mortgage: "x", personal: [1], verdict: {}, via: 9, email: "", adopted: "2" },
      { changed: [1, null, "phone"], role: { from: "admin" }, paper: "", to: "", method: "telepathy", verdict: "burnt" },
    ];
    for (const action of [...AUDIT_ACTIONS, "something.new"]) {
      for (const details of strange) {
        const text = auditDetail(action, details);
        expect(text, action).not.toMatch(broken);
        expect(text, action).not.toMatch(/[a-z_]{4,}/);
      }
    }
  });

  it("never repeats a phone or a password the log was handed by mistake", () => {
    const leak = { phone: "966500000101", password: "correct horse battery", changed: ["phone"], nationalId: "1012345674", token: "abc123abc123" };
    for (const action of AUDIT_ACTIONS) {
      const text = auditDetail(action, leak);
      expect(text, action).not.toMatch(/\d{6,}/);
      expect(text, action).not.toContain("horse");
      expect(text, action).not.toContain("abc123");
    }
  });
});

/** The wording of VAT finance: what a study found, what to ask, and the papers. */
import { VAT_REGISTRATION_FLOOR, type TaxStanding, type VatConcern, type VatFinding, type VatPaper, type VatTerms } from "@/domain/vat";
import { dayOfIso, money, months, percent } from "./format";

export const TAX_STANDING: Record<TaxStanding, string> = { clear: "كلها مقدّمة ومسددة", owing: "عليه متأخرات", unknown: "لم نسأل" };

export const VAT_PAPER: Record<VatPaper, string> = {
  application: "نموذج طلب الجهة",
  owner_id: "هوية المالك أو الملاك",
  cr: "السجل التجاري",
  vat_certificate: "شهادة التسجيل في ضريبة القيمة المضافة",
  vat_returns: "إقرارات ضريبة القيمة المضافة لآخر 12 شهراً",
  licence: "رخصة النشاط مع صور الموقع",
  address: "العنوان الوطني",
  articles: "للشركات: عقد التأسيس وقرار الشركاء",
};

export function vatFindingText(finding: VatFinding): string {
  switch (finding.code) {
    case "NO_SALES":
      return "لا مبيعات في الإقرارات، والتمويل مبني عليها.";
    case "UNDER_LEAST":
      return `أقل من أدنى تمويل لديها، وهو ${money(finding.least)}.`;
    case "TOO_NEW":
      return `تشترط أن يمضي على النشاط ${months(finding.months)}.`;
    case "SALES_MISSING":
      return "اكتب المبيعات المصرّح بها.";
    case "SHARE_UNKNOWN":
      return "اسأل الجهة: كم تموّل من المبيعات؟";
    case "AGE_UNKNOWN":
      return `تشترط نشاطاً عمره ${months(finding.months)}. اسأل العميل.`;
    case "REQUIRED_AGE_UNKNOWN":
      return "اسأل الجهة: كم أقل عمر للنشاط؟";
    case "CAPPED":
      return `المطلوب أعلى من سقفها، وهو ${money(finding.most)}.`;
  }
}

export const VAT_CONCERN: Record<VatConcern, string> = {
  UNDER_REGISTRATION: `المبيعات أقل من ${money(VAT_REGISTRATION_FLOOR)}، وهو حد التسجيل الاختياري في الضريبة. راجع الرقم.`,
  TAX_OWING: "على المنشأة متأخرات لهيئة الزكاة والضريبة. تُسدَّد قبل التقديم.",
  TAX_UNKNOWN: "تأكد أن كل الإقرارات مقدّمة ومسددة.",
  IN_DEFAULT: "يوجد تعثر في سمة. اسأل الجهة قبل تجهيز الملف.",
};

const UNTOLD = "لم تُعلنه";

/** What a lender publishes about its VAT finance, term by term. */
export const vatTermLines = (terms: VatTerms): { label: string; value: string }[] => [
  { label: "أدنى مبلغ", value: terms.minAmount == null ? UNTOLD : money(terms.minAmount) },
  { label: "أقصى مبلغ", value: terms.maxAmount == null ? UNTOLD : money(terms.maxAmount) },
  { label: "أقصى مدة", value: terms.maxTenor == null ? UNTOLD : months(terms.maxTenor) },
  { label: "الهامش يبدأ من", value: terms.rateFrom == null ? UNTOLD : percent(terms.rateFrom) },
  { label: "نسبته من المبيعات", value: terms.salesShare == null ? UNTOLD : percent(terms.salesShare) },
  { label: "عمر النشاط", value: terms.minMonths == null ? UNTOLD : terms.minMonths === 0 ? "لا يشترط" : months(terms.minMonths) },
];

export const checkedText = (terms: VatTerms): string => (terms.checkedOn ? `روجعت في ${dayOfIso(terms.checkedOn)}` : "لم تُراجع");

"use client";

import { useMemo, useState } from "react";
import { months, plainMoney } from "@/copy/format";
import { checkedText, TAX_STANDING, VAT_CONCERN, VAT_PAPER, vatFindingText, vatTermLines } from "@/copy/vat";
import { studyVat, VAT_PAPERS, type VatFacts, type VatOffer, type VatTerms } from "@/domain/vat";
import { Check, NumberField, SelectField } from "@/ui/fields";
import { Num } from "@/ui/Num";

const START: VatFacts = { declaredSales: null, requested: null, tenor: null, monthsRunning: null, tax: "unknown", inDefault: false };

function Offer({ offer }: { offer: VatOffer }) {
  const { terms } = offer;
  return (
    <li className="route">
      <div className="route-who">
        <b>{terms.lenderName}</b>
        <small>{terms.name}</small>
        <span className="route-state" data-result={offer.verdict === "refused" ? "not_eligible" : "needs_verification"}>
          {offer.verdict === "refused" ? "لا تناسب" : "تُسأل الجهة"}
        </span>
      </div>
      <dl className="route-figures">
        <div>
          <dt>القسط لا يقل عن</dt>
          <dd>{offer.installmentFrom ? <Num value={offer.installmentFrom} /> : "غير معلن"}</dd>
        </div>
        <div>
          <dt>المدة</dt>
          <dd>{offer.tenor ? months(offer.tenor) : "غير معلنة"}</dd>
        </div>
      </dl>
      <p className="route-keep">
        <small>المبلغ</small>
        {offer.amount ? <Num value={offer.amount} /> : <span>لا يوجد</span>}
      </p>
      {offer.findings.length > 0 && (
        <ul className="route-notes">
          {offer.findings.map((finding) => (
            <li key={finding.code}>{vatFindingText(finding)}</li>
          ))}
        </ul>
      )}
      <details className="more vat-terms">
        <summary>ما أعلنته الجهة</summary>
        <dl className="route-figures">
          {vatTermLines(terms).map((line) => (
            <div key={line.label}>
              <dt>{line.label}</dt>
              <dd>{line.value}</dd>
            </div>
          ))}
        </dl>
        <p className="calc-basis">
          {checkedText(terms)}
          {terms.sourceUrl && (
            <>
              {" · "}
              <a className="note-link" href={terms.sourceUrl} target="_blank" rel="noreferrer">
                صفحة الجهة
              </a>
            </>
          )}
        </p>
      </details>
    </li>
  );
}

export function VatStudyView({ products }: { products: VatTerms[] }) {
  const [facts, setFacts] = useState<VatFacts>(START);
  const set =
    <K extends keyof VatFacts>(key: K) =>
    (value: VatFacts[K]) =>
      setFacts((before) => ({ ...before, [key]: value }));
  const study = useMemo(() => studyVat(facts, products), [facts, products]);
  const asked = !!facts.requested;
  const open = study.offers.filter((offer) => offer.verdict === "ask");
  const most = Math.max(0, ...open.map((offer) => offer.amount ?? 0));

  return (
    <div className="calc">
      <aside className="tile calc-form" aria-label="بيانات المنشأة">
        <div className="calc-salary">
          <NumberField label="المبيعات المصرّح بها في آخر 12 شهراً" money value={facts.declaredSales} onChange={set("declaredSales")} />
        </div>
        <div className="fields">
          <NumberField label="المبلغ المطلوب" money value={facts.requested} onChange={set("requested")} />
          <NumberField label="المدة" suffix="شهراً" max={420} placeholder="الأقصى" value={facts.tenor} onChange={set("tenor")} />
          <NumberField label="عمر النشاط" suffix="شهراً" max={720} value={facts.monthsRunning} onChange={set("monthsRunning")} />
          <SelectField label="الإقرارات" value={facts.tax} onChange={set("tax")} options={TAX_STANDING} />
        </div>
        <Check label="على المالك أو المنشأة تعثر في سمة" checked={facts.inDefault} onChange={set("inDefault")} />
      </aside>

      <div className="calc-out">
        <section className="tile tile--verdict calc-verdict" data-verdict={asked && most ? "go" : "short"}>
          <div className="verdict-text" aria-live="polite">
            <p className="label">قراءة أولية، وليست موافقة</p>
            {!asked ? (
              <>
                <h2 className="verdict-say">اكتب المبلغ المطلوب</h2>
                <p className="calc-at">ثم المبيعات كما في الإقرارات.</p>
              </>
            ) : most ? (
              <>
                <h2 className="verdict-say">{open.length === 1 ? "جهة واحدة تُسأل" : open.length === 2 ? "جهتان تُسألان" : `${open.length} جهات تُسأل`}</h2>
                <p className="verdict-keep">
                  <span>حتى</span> <b className="num">{plainMoney(most)}</b> <span>ريال</span>
                </p>
              </>
            ) : (
              <>
                <h2 className="verdict-say">لا جهة مناسبة</h2>
                <p className="calc-at">سبب كل جهة مكتوب تحتها.</p>
              </>
            )}
          </div>
        </section>

        {study.offers.length > 0 && (
          <section className="tile calc-lenders">
            <p className="label">الجهات</p>
            <ol className="routes">
              {study.offers.map((offer) => (
                <Offer key={offer.terms.id} offer={offer} />
              ))}
            </ol>
          </section>
        )}

        <div className="calc-pair">
          {asked && study.concerns.length > 0 && (
            <section className="tile tile--notes">
              <p className="label">قبل التقديم</p>
              {study.concerns.map((concern) => (
                <p key={concern} className="note" data-level="warn">
                  <span>{VAT_CONCERN[concern]}</span>
                </p>
              ))}
            </section>
          )}
          <section className="tile">
            <p className="label">المستندات</p>
            {VAT_PAPERS.map((paper) => (
              <p key={paper} className="note">
                <span>{VAT_PAPER[paper]}</span>
              </p>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}

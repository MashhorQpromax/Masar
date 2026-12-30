import { boolean, date, index, integer, jsonb, text, uniqueIndex, type AnyPgColumn } from "drizzle-orm/pg-core";
import { at, bytea, createdAt, id, masar, money, percent } from "./_shared";
import { brokers } from "./brokers";
import { users } from "./identity";
import { lenders, productConditions } from "./lenders";
import { lenderRequests } from "./requests";

export const documentStatus = masar.enum("document_status", ["missing", "received", "verified", "rejected"]);
export const outcomeDecision = masar.enum("outcome_decision", ["approved", "approved_modified", "rejected"]);

export const clients = masar.table(
  "clients",
  {
    id: id(),
    fileNo: text().notNull().unique(),
    fullName: text().notNull(),
    nationalId: text(),
    phone: text(),
    email: text(),
    birthYear: integer(),
    nationality: text().notNull().default("saudi"),
    maritalStatus: text(),
    dependents: integer(),
    city: text(),
    employer: text(),
    sector: text().notNull().default("gov"),
    jobTitle: text(),
    /** How the client is employed: permanent, for a fixed term, or on probation. Null: nobody wrote it down. */
    contractType: text(),
    serviceMonths: integer(),
    basicSalary: money(),
    totalSalary: money(),
    otherIncome: money(),
    salaryBank: text(),
    simah: text().notNull().default("unknown"),
    ownsHome: boolean(),
    housingSupport: boolean().notNull().default(false),
    propertyValue: money(),
    coIncome: money(),
    /** Fields that only some finance types need, such as project finance details. */
    extra: jsonb().$type<Record<string, unknown>>(),
    financeType: text().notNull().default("personal"),
    requestedAmount: money(),
    requestedTenor: integer(),
    purpose: text(),
    priority: text(),
    status: text().notNull().default("study"),
    eligibility: text().notNull().default("pending"),
    nextStep: text(),
    nextStepDue: date(),
    /** Where the request stands in the follow-up app (`FOLLOW_STATES`). Null: the file was never followed there. */
    followState: text(),
    /** What is asked for, in the follow-up app's own list (`FOLLOW_KINDS`). */
    followKind: text(),
    /** The person of the office the request is with. Null: nobody took it yet. */
    ownerId: integer().references(() => users.id, { onDelete: "set null" }),
    source: text(),
    /** The broker who brought the request and follows it through their link. */
    brokerId: integer().references(() => brokers.id, { onDelete: "set null" }),
    /** When the client consented to processing their personal data (PDPL). */
    consentAt: at(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [index("clients_status_idx").on(t.status), index("clients_owner_idx").on(t.ownerId), index("clients_broker_idx").on(t.brokerId)],
);

export const obligations = masar.table(
  "obligations",
  {
    id: id(),
    clientId: integer()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    kind: text().notNull(),
    lender: text(),
    monthly: money().notNull(),
    remaining: money(),
    endDate: date(),
  },
  (t) => [index("obligations_client_idx").on(t.clientId)],
);

/**
 * What a person answered about one client and one of a lender's special conditions. One row per
 * condition and client: answering again replaces it, and the audit log keeps what stood before. No
 * row means nobody answered, which is never read as the condition being met.
 */
export const conditionAnswers = masar.table(
  "condition_answers",
  {
    id: id(),
    conditionId: integer()
      .notNull()
      .references(() => productConditions.id, { onDelete: "cascade" }),
    clientId: integer()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    answer: text().notNull(),
    userId: integer().references(() => users.id, { onDelete: "set null" }),
    answeredAt: createdAt(),
  },
  (t) => [uniqueIndex("condition_answers_condition_client_idx").on(t.conditionId, t.clientId), index("condition_answers_client_idx").on(t.clientId)],
);

/**
 * A paper of a client's file: one the engine knows by its code, or one a person added by name.
 * A row appears once something happens to the paper. What a deal needs is worked out, not stored.
 */
export const documents = masar.table(
  "documents",
  {
    id: id(),
    clientId: integer()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    code: text().notNull(),
    /** The name a person gave a paper they added. Null for a paper known by its code. */
    label: text(),
    status: documentStatus().notNull().default("missing"),
    /** Why the paper was sent back. */
    note: text(),
    /**
     * The figures the person who checked the paper wrote down from it, by the fact each states: a
     * salary, a year of birth. Kept only while the paper stands as verified. Null: nothing was written.
     */
    stated: jsonb().$type<Record<string, number>>(),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [uniqueIndex("documents_client_code_idx").on(t.clientId, t.code)],
);

/** A file kept for a paper. A paper holds several: a statement photographed page by page is one paper. */
export const documentFiles = masar.table(
  "document_files",
  {
    id: id(),
    docId: integer()
      .notNull()
      .references(() => documents.id, { onDelete: "cascade" }),
    name: text().notNull(),
    /** What the file really is, read from its bytes: pdf, jpeg, png or webp. */
    kind: text().notNull(),
    size: integer().notNull(),
    sha256: text().notNull(),
    uploadedBy: integer().references(() => users.id, { onDelete: "set null" }),
    uploadedAt: createdAt(),
  },
  (t) => [uniqueIndex("document_files_doc_sha_idx").on(t.docId, t.sha256)],
);

/** File contents, kept apart from the file row so listing files never loads them. */
export const fileBlobs = masar.table("file_blobs", {
  fileId: integer()
    .primaryKey()
    .references(() => documentFiles.id, { onDelete: "cascade" }),
  data: bytea().notNull(),
});

export const notes = masar.table(
  "notes",
  {
    id: id(),
    clientId: integer()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    kind: text().notNull().default("note"),
    body: text().notNull(),
    userId: integer().references(() => users.id, { onDelete: "set null" }),
    /** The broker a word was written to, or who wrote it. A broker reads only the words that carry their own number. */
    brokerId: integer().references(() => brokers.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("notes_client_idx").on(t.clientId)],
);

/** A saved eligibility study: the verdict and the full snapshot it was based on. */
export const studies = masar.table(
  "studies",
  {
    id: id(),
    clientId: integer()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    verdict: text().notNull(),
    snapshot: jsonb().notNull(),
    analystOpinion: text(),
    userId: integer().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("studies_client_idx").on(t.clientId)],
);

export const creditReports = masar.table(
  "credit_reports",
  {
    id: id(),
    clientId: integer()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    /** The parsed SIMAH report. */
    report: jsonb().notNull(),
    grade: text(),
    derivedSimah: text(),
    /** The PDF the report was read from, kept with the client's papers. */
    fileId: integer().references(() => documentFiles.id, { onDelete: "set null" }),
    userId: integer().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("credit_reports_client_idx").on(t.clientId)],
);

export const applications = masar.table(
  "applications",
  {
    id: id(),
    clientId: integer()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    lenderId: integer().references(() => lenders.id, { onDelete: "set null" }),
    productName: text(),
    amount: money(),
    tenor: integer(),
    installment: money(),
    refNo: text(),
    status: text().notNull().default("draft"),
    submittedAt: at(),
    decidedAt: at(),
    note: text(),
    createdBy: integer().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: createdAt(),
  },
  (t) => [index("applications_client_idx").on(t.clientId)],
);

/** What a lender actually decided. The matching engine learns from these. */
export const outcomes = masar.table(
  "outcomes",
  {
    id: id(),
    applicationId: integer().references(() => applications.id, { onDelete: "set null" }),
    clientId: integer().references(() => clients.id, { onDelete: "set null" }),
    lenderId: integer()
      .notNull()
      .references(() => lenders.id, { onDelete: "cascade" }),
    financeType: text().notNull(),
    sector: text().notNull(),
    salary: money(),
    age: integer(),
    simah: text(),
    decision: outcomeDecision().notNull(),
    requestedAmount: money(),
    estimatedAmount: money(),
    approvedAmount: money(),
    approvedRate: percent(),
    approvedTenor: integer(),
    conditions: jsonb().$type<string[]>().notNull().default([]),
    reason: text(),
    note: text(),
    /**
     * The paper in the client's file that holds the lender's answer in writing. Only a written answer
     * confirms an opportunity. Null: the answer was recorded from what the lender said.
     */
    replyPaperId: integer().references(() => documents.id, { onDelete: "set null" }),
    /** The office's request this answers. Null: the answer came without one. */
    requestId: integer().references((): AnyPgColumn => lenderRequests.id, { onDelete: "set null" }),
    /** The day the lender answered, as a day in Riyadh. Null: the day it was recorded. */
    answeredOn: date({ mode: "string" }),
    /** The lender's answer in its own words, as the request keeps it. */
    replyText: text(),
    userId: integer().references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("outcomes_lender_idx").on(t.lenderId, t.financeType), index("outcomes_client_idx").on(t.clientId)],
);

/**
 * A client's analysis approved by the person who may sign the office's recommendation. Each print
 * is of a part the approval rests on (the file, the record, the lenders' terms, the result); when one
 * no longer matches, the approval has fallen. What the analysis read and found is kept as it was.
 */
export const analysisApprovals = masar.table(
  "analysis_approvals",
  {
    id: id(),
    clientId: integer()
      .notNull()
      .references(() => clients.id, { onDelete: "cascade" }),
    userId: integer().references(() => users.id, { onDelete: "set null" }),
    /** The approver's name as it was, so the log reads the same after their account is gone. */
    approver: text(),
    verdict: text().notNull(),
    complete: boolean().notNull(),
    /** Why an incomplete recommendation was approved all the same. Null for a complete one approved without a word. */
    reason: text(),
    fingerprint: jsonb().$type<Record<string, string>>().notNull(),
    /** What the recommendation said: `ApprovalSummary`. */
    summary: jsonb().$type<Record<string, unknown>>().notNull(),
    /** What the analysis read and found, as it was: the file's facts, the record's id and the whole result. */
    basis: jsonb().$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("analysis_approvals_client_idx").on(t.clientId)],
);

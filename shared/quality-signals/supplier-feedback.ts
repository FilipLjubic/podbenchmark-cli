import type { SupplierId } from "../kernel/suppliers";

export const SUPPLIER_FEEDBACK_VERDICTS = [
  "mostly_positive",
  "mixed",
  "frequent_complaints",
  "insufficient",
] as const;

export type SupplierFeedbackVerdict =
  (typeof SUPPLIER_FEEDBACK_VERDICTS)[number];

export const SUPPLIER_FEEDBACK_LABELS: Readonly<
  Record<SupplierFeedbackVerdict, string>
> = {
  mostly_positive: "Mostly positive",
  mixed: "Mixed",
  frequent_complaints: "Frequent complaints",
  insufficient: "Not enough recent feedback",
};

export const SUPPLIER_FEEDBACK_METHODOLOGY_PATH = "/how-we-rate-suppliers";

export type SupplierFeedbackRecord = {
  supplierId: SupplierId;
  verdict: SupplierFeedbackVerdict;
  label: string;
  mainComplaint: string | null;
  channelNotes: string[];
  periodLabel: string | null;
  observedFrom: string | null;
  observedTo: string | null;
  recentReviewCount: number;
  coveredMonths: number;
};

export type SupplierFeedbackAsset = {
  schemaVersion: 1;
  generatedAt: string;
  methodologyPath: typeof SUPPLIER_FEEDBACK_METHODOLOGY_PATH;
  suppliers: SupplierFeedbackRecord[];
};

const VERDICT_SET = new Set<string>(SUPPLIER_FEEDBACK_VERDICTS);

export function isSupplierFeedbackVerdict(
  value: string
): value is SupplierFeedbackVerdict {
  return VERDICT_SET.has(value);
}

export function formatFeedbackDetail(
  record: SupplierFeedbackRecord
): string | null {
  if (record.verdict === "insufficient") return null;
  const parts: string[] = [];
  if (record.mainComplaint) {
    parts.push(`Main issue: ${record.mainComplaint.toLowerCase()}`);
  }
  if (record.channelNotes[0]) {
    parts.push(record.channelNotes[0]);
  }
  if (record.periodLabel) {
    parts.push(record.periodLabel);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

/** The one line worth showing under a verdict in a table; null when there is none. */
export function formatFeedbackNote(
  record: SupplierFeedbackRecord
): string | null {
  if (record.verdict === "insufficient") return null;
  if (record.channelNotes[0]) return record.channelNotes[0];
  return record.mainComplaint
    ? `Main issue: ${record.mainComplaint.toLowerCase()}`
    : null;
}

import { normalizeMerchantKey, type ParsedFinanceEvent } from "./psecuParse.ts";

export type DedupCandidate = {
  id: string;
  amountMinor: number;
  postedAt: string;
  merchantName: string;
  duplicateOfTransactionId?: string;
};

function dayBucket(iso: string): number {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 0;
  return Math.floor(ms / 86_400_000);
}

export function softFingerprint(input: {
  amountMinor: number;
  postedAt: string;
  merchantName: string;
}): string {
  return `${input.amountMinor}|${dayBucket(input.postedAt)}|${normalizeMerchantKey(input.merchantName)}`;
}

function merchantsCompatible(a: string, b: string): boolean {
  const left = normalizeMerchantKey(a);
  const right = normalizeMerchantKey(b);
  if (!left || !right) return false;
  return left === right || left.includes(right) || right.includes(left);
}

/**
 * Link soft duplicates: same amount, same calendar day (±1), compatible merchant.
 * Prefer keeping an existing primary row; never delete — only mark `duplicateOfTransactionId`.
 */
export function linkSoftDuplicates<T extends DedupCandidate>(rows: T[]): T[] {
  const primaries: T[] = [];
  const result: T[] = [];

  for (const row of rows) {
    if (row.duplicateOfTransactionId) {
      result.push(row);
      continue;
    }
    const day = dayBucket(row.postedAt);
    const match = primaries.find((primary) => {
      if (primary.amountMinor !== row.amountMinor) return false;
      const primaryDay = dayBucket(primary.postedAt);
      if (Math.abs(primaryDay - day) > 1) return false;
      return merchantsCompatible(primary.merchantName, row.merchantName);
    });
    if (match) {
      result.push({ ...row, duplicateOfTransactionId: match.id });
      continue;
    }
    primaries.push(row);
    result.push(row);
  }
  return result;
}

export function eventToFingerprint(event: ParsedFinanceEvent): string {
  return softFingerprint({
    amountMinor: event.amountMinor,
    postedAt: event.postedAt,
    merchantName: event.merchantName,
  });
}

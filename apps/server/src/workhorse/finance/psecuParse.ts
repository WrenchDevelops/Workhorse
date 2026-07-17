// @effect-diagnostics globalDate:off
import { categorizeFromText } from "./categorize.ts";
import { htmlToPlainText } from "./htmlText.ts";
import { parseMoneyToMinor } from "./money.ts";

export type GmailIngestMessage = {
  gmailId: string;
  threadId?: string;
  rfcMessageId?: string;
  from: string;
  subject: string;
  internalDate: string;
  snippet: string;
  bodyText: string;
};

export type ParsedFinanceKind =
  | "purchase"
  | "withdrawal"
  | "deposit"
  | "transfer"
  | "bill"
  | "statement"
  | "balance"
  | "other";

export type ParsedFinanceEvent = {
  gmailId: string;
  rfcMessageId?: string;
  from: string;
  subject: string;
  kind: ParsedFinanceKind;
  merchantName: string;
  originalDescription: string;
  amountMinor: number;
  currency: "USD";
  direction: "income" | "expense" | "transfer";
  postedAt: string;
  pending: boolean;
  category: string;
  /** Rule-based score in [0,1] — not an AI confidence. */
  confidence: number;
  availableBalanceMinor?: number;
  nextExpectedAt?: string;
  autoPay?: boolean;
  sourceLabel: "psecu" | "related";
};

const PSECU_SENDER =
  /(?:^|[\s<])(?:alerts@notifications\.psecu\.com|[^@\s]+@(?:hello\.)?psecu\.com)(?:>|$)/i;

const FINANCIAL_CONTEXT =
  /\b(purchase|transaction|debit|credit|deposit|withdrawal|withdrawn|posted|authorized|bill|payment due|due date|autopay|auto-pay|invoice|statement|available balance|account balance|amount)\b/i;

const AMOUNT_PATTERNS: RegExp[] = [
  /(?:\$|usd\s*)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /(?:amount|total|charged|for)\s*[:=]?\s*(?:\$|usd\s*)?\s*([\d,]+(?:\.\d{1,2})?)/i,
];

const MERCHANT_PATTERNS: RegExp[] = [
  /(?:at|with|to|from|merchant(?:\s+name)?)\s*[:-]?\s*([A-Za-z0-9][A-Za-z0-9 &.'\-/#]{1,80})/i,
  /(?:purchase|payment|deposit|withdrawal)\s+(?:of\s+[^]+?\s+)?(?:at|to|from)\s+([A-Za-z0-9][A-Za-z0-9 &.'\-/#]{1,80})/i,
];

const BALANCE_PATTERNS: RegExp[] = [
  /(?:available|current|account)\s+balance(?:\s+is)?\s*[:=]?\s*(?:\$|usd\s*)?\s*([\d,]+(?:\.\d{1,2})?)/i,
  /balance\s*[:=]\s*(?:\$|usd\s*)?\s*([\d,]+(?:\.\d{1,2})?)/i,
];

const DATE_PATTERNS: RegExp[] = [
  /\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2},?\s+\d{4})\b/i,
  /\b(\d{1,2}\/\d{1,2}\/\d{2,4})\b/,
  /\b(\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?)\b/,
];

function firstCapture(patterns: RegExp[], text: string): string | null {
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (match?.[1]?.trim()) return match[1].trim();
  }
  return null;
}

function parsePostedAt(raw: string | null, fallbackIso: string): string {
  if (!raw) return fallbackIso;
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(raw);
  if (us) {
    const year = us[3]!.length === 2 ? 2000 + Number(us[3]) : Number(us[3]);
    const date = new Date(year, Number(us[1]) - 1, Number(us[2]));
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return fallbackIso;
}

function cleanMerchant(raw: string | null, subject: string, kind: ParsedFinanceKind): string {
  if (raw) {
    return raw
      .replace(/\s+(on|at|for|was|is|has|posted|authorized|pending)\b.*$/i, "")
      .replace(/[.,;:]+$/g, "")
      .replace(/\s{2,}/g, " ")
      .trim()
      .slice(0, 80);
  }
  if (kind === "deposit") return "Deposit";
  if (kind === "withdrawal") return "Withdrawal";
  if (kind === "bill")
    return subject.replace(/\b(bill|payment|due|reminder|notice)\b/gi, "").trim() || "Bill";
  if (kind === "statement") return "Statement";
  return subject.trim().slice(0, 80) || "PSECU alert";
}

function detectKind(subject: string, body: string): ParsedFinanceKind {
  const text = `${subject}\n${body}`;
  if (/\b(bill|payment due|due date|invoice|autopay|auto-pay)\b/i.test(text)) return "bill";
  if (/\bstatement\b/i.test(text)) return "statement";
  if (/\b(deposit|direct deposit|credited|credit posted)\b/i.test(text)) return "deposit";
  if (/\b(transfer)\b/i.test(text)) return "transfer";
  if (/\b(withdrawal|withdrawn|atm)\b/i.test(text)) return "withdrawal";
  if (/\b(purchase|debit card|card purchase|authorized|merchant)\b/i.test(text)) return "purchase";
  if (
    /\b(available balance|account balance)\b/i.test(text) &&
    !AMOUNT_PATTERNS.some((p) => p.test(text))
  ) {
    return "balance";
  }
  return "other";
}

function directionFor(kind: ParsedFinanceKind): "income" | "expense" | "transfer" {
  if (kind === "deposit") return "income";
  if (kind === "transfer") return "transfer";
  return "expense";
}

function isPsecuSender(from: string): boolean {
  return PSECU_SENDER.test(from);
}

/**
 * Related (non-PSECU) mail is accepted only when it looks like a bill/payment notice
 * with an extractable dollar amount — keyword + amount rules, no ML.
 */
export function isFinancialContextEmail(message: GmailIngestMessage): boolean {
  if (isPsecuSender(message.from)) return true;
  const text = `${message.subject}\n${message.snippet}\n${message.bodyText}`;
  if (!FINANCIAL_CONTEXT.test(text)) return false;
  return firstCapture(AMOUNT_PATTERNS, text) !== null;
}

export function parseFinanceEmail(message: GmailIngestMessage): ParsedFinanceEvent | null {
  if (!isFinancialContextEmail(message)) return null;

  const body = htmlToPlainText(message.bodyText || message.snippet || "");
  const text = `${message.subject}\n${body}`;
  const kind = detectKind(message.subject, body);
  const amountRaw = firstCapture(AMOUNT_PATTERNS, text);
  const amountMinor = amountRaw ? parseMoneyToMinor(amountRaw) : null;

  // Balance-only notices without a transaction amount are not ledger rows.
  if (kind === "balance" || amountMinor === null || amountMinor <= 0) {
    if (kind === "balance" || kind === "statement") return null;
    // Bills sometimes bury amount later — still require an amount.
    return null;
  }

  const merchant = cleanMerchant(firstCapture(MERCHANT_PATTERNS, text), message.subject, kind);
  const balanceRaw = firstCapture(BALANCE_PATTERNS, text);
  const availableBalanceMinor = balanceRaw
    ? (parseMoneyToMinor(balanceRaw) ?? undefined)
    : undefined;
  const postedAt = parsePostedAt(firstCapture(DATE_PATTERNS, text), message.internalDate);
  const pending = /\b(pending|authorized|authorization)\b/i.test(text) && !/\bposted\b/i.test(text);
  const autoPay = /\b(auto[- ]?pay|autopay)\b/i.test(text);
  const psecu = isPsecuSender(message.from);
  const confidence = psecu ? (kind === "other" ? 0.72 : 0.94) : kind === "bill" ? 0.78 : 0.62;

  const nextExpectedAt =
    kind === "bill"
      ? parsePostedAt(firstCapture(DATE_PATTERNS, text), message.internalDate)
      : undefined;

  return {
    gmailId: message.gmailId,
    ...(message.rfcMessageId ? { rfcMessageId: message.rfcMessageId } : {}),
    from: message.from,
    subject: message.subject,
    kind,
    merchantName: merchant,
    originalDescription: message.subject.trim() || `${kind} alert`,
    amountMinor,
    currency: "USD",
    direction: directionFor(kind),
    postedAt,
    pending,
    category: categorizeFromText(
      kind === "deposit" ? "direct deposit" : undefined,
      merchant,
      message.subject,
      body,
      kind,
    ),
    confidence,
    ...(availableBalanceMinor !== undefined && availableBalanceMinor >= 0
      ? { availableBalanceMinor }
      : {}),
    ...(nextExpectedAt ? { nextExpectedAt } : {}),
    ...(kind === "bill" ? { autoPay } : {}),
    sourceLabel: psecu ? "psecu" : "related",
  };
}

export function normalizeMerchantKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(inc|llc|co|corp|the)\b/g, "")
    .replace(/\b\d{2,}\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
